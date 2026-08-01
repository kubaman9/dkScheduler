import { env } from "../env";
import { toLocalDateString, toLocalTimeString } from "../time";
import type { FetchStats, NormalizedClass } from "./types";

/**
 * Daxko / ZenPlanner partner Class API client.
 *
 * This is the preferred source: it is a supported integration point, it needs
 * no robots.txt gymnastics, and it doesn't break when ZenPlanner reskins their
 * website. It only runs when credentials are configured.
 *
 * The exact resource path and field names vary by partner contract
 * (docs.partners.daxko.com/openapi/ZenPlanner/v1/). `normalizeApiClass()`
 * therefore accepts the handful of shapes we've seen and is unit-tested — if
 * your contract differs, that function is the single place to adjust.
 */

export class ApiNotConfiguredError extends Error {
  constructor() {
    super("ZenPlanner partner API credentials are not configured.");
    this.name = "ApiNotConfiguredError";
  }
}

type TokenCache = { token: string; expiresAt: number };
let tokenCache: TokenCache | null = null;

async function getAccessToken(): Promise<string> {
  const config = env.zenplanner;
  if (config.apiToken) return config.apiToken;

  if (tokenCache && tokenCache.expiresAt > Date.now() + 30_000) return tokenCache.token;

  if (!config.clientId || !config.clientSecret) throw new ApiNotConfiguredError();

  const response = await fetch(`${config.apiBaseUrl.replace(/\/+$/, "")}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...(config.studioId ? { scope: config.studioId } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`Partner API token request failed: ${response.status} ${response.statusText}`);
  }

  const payload = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!payload.access_token) throw new Error("Partner API token response contained no access_token.");

  tokenCache = {
    token: payload.access_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000,
  };
  return tokenCache.token;
}

type UnknownRecord = Record<string, unknown>;

function pick(record: UnknownRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Map one partner-API record onto our normalized shape. Exported for tests. */
export function normalizeApiClass(raw: UnknownRecord, timeZone: string): NormalizedClass | null {
  const sourceId =
    asString(pick(raw, "id", "classId", "occurrenceId", "appointmentId", "sessionId")) ??
    (asNumber(pick(raw, "id", "classId")) !== undefined
      ? String(pick(raw, "id", "classId"))
      : undefined);

  const startRaw = asString(pick(raw, "startDateTime", "startsAt", "start", "startTime", "beginDateTime"));
  if (!sourceId || !startRaw) return null;

  const start = new Date(startRaw);
  if (Number.isNaN(start.getTime())) return null;

  const endRaw = asString(pick(raw, "endDateTime", "endsAt", "end", "endTime", "finishDateTime"));
  let end = endRaw ? new Date(endRaw) : null;
  if (!end || Number.isNaN(end.getTime())) {
    const duration = asNumber(pick(raw, "durationMinutes", "duration", "lengthMinutes"));
    end = new Date(start.getTime() + (duration ?? 60) * 60_000);
  }

  const staff = pick(raw, "instructor", "staff", "staffName", "trainer", "coach");
  const instructor =
    asString(staff) ??
    (typeof staff === "object" && staff !== null
      ? asString(pick(staff as UnknownRecord, "name", "fullName", "displayName")) ?? ""
      : "");

  const location = pick(raw, "location", "room", "studio", "facility");
  const locationName =
    asString(location) ??
    (typeof location === "object" && location !== null
      ? asString(pick(location as UnknownRecord, "name", "displayName")) ?? ""
      : "");

  const capacity = asNumber(pick(raw, "capacity", "maxCapacity", "maxEnrollment", "spots", "size"));

  return {
    sourceId,
    name: asString(pick(raw, "name", "className", "title", "description")) ?? "Class",
    description: asString(pick(raw, "descriptionText", "details", "summary")) ?? "",
    instructor,
    location: locationName,
    date: toLocalDateString(start, timeZone),
    startTime: toLocalTimeString(start, timeZone),
    endTime: toLocalTimeString(end, timeZone),
    capacity: capacity ?? null,
    cancelled: pick(raw, "cancelled", "isCancelled", "canceled") === true,
  };
}

function extractList(payload: unknown): UnknownRecord[] {
  if (Array.isArray(payload)) return payload as UnknownRecord[];
  if (typeof payload === "object" && payload !== null) {
    for (const key of ["data", "items", "results", "classes", "sessions"]) {
      const value = (payload as UnknownRecord)[key];
      if (Array.isArray(value)) return value as UnknownRecord[];
    }
  }
  return [];
}

export type ApiFetchOptions = {
  from: Date;
  to: Date;
};

export async function fetchClassesFromApi(options: ApiFetchOptions): Promise<{
  classes: NormalizedClass[];
  stats: FetchStats;
}> {
  const config = env.zenplanner;
  if (!config.hasApiCredentials) throw new ApiNotConfiguredError();

  const stats: FetchStats = { requestCount: 0, warnings: [] };
  const token = await getAccessToken();

  const url = new URL(`${config.apiBaseUrl.replace(/\/+$/, "")}/classes`);
  url.searchParams.set("startDate", options.from.toISOString());
  url.searchParams.set("endDate", options.to.toISOString());
  if (config.studioId) url.searchParams.set("studioId", config.studioId);

  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  stats.requestCount += 1;

  if (!response.ok) {
    throw new Error(`Partner API request failed: ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  const rows = extractList(payload);
  if (rows.length === 0) stats.warnings.push("Partner API returned no class records for the requested window.");

  const classes: NormalizedClass[] = [];
  for (const row of rows) {
    const normalized = normalizeApiClass(row, env.gymTimezone);
    if (normalized) classes.push(normalized);
    else stats.warnings.push("Skipped a partner API record that had no id or start time.");
  }

  return { classes, stats };
}
