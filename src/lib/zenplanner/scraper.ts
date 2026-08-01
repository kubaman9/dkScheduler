import { env } from "../env";
import { pad, toLocalDateString } from "../time";
import { fetchRobots, isPathAllowed } from "./robots";
import { addMinutesToClockString, parseMonthCalendar, parseOccurrenceDetail, type MonthOccurrence } from "./parse";
import type { FetchStats, NormalizedClass } from "./types";

/** Used when neither the detail page nor the next class tells us the end time. */
const FALLBACK_DURATION_MINUTES = 60;

export class ScrapeDisabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScrapeDisabledError";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getText(url: string, userAgent: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "user-agent": userAgent,
      accept: "text/html,application/xhtml+xml",
    },
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`GET ${url} returned ${response.status} ${response.statusText}`);
  }
  return response.text();
}

export type ScrapeOptions = {
  /** Months to fetch, including the current one. */
  monthsAhead?: number;
  fetchDetails?: boolean;
  /** Reference "now" — injectable for tests. */
  now?: Date;
};

/**
 * Fetch and normalise the public ZenPlanner calendar.
 *
 * Guard rails, in order:
 *  1. Refuses to run unless the gym has explicitly opted in
 *     (`ZENPLANNER_SCRAPE_ENABLED=true`) — the site's robots.txt disallows
 *     /calendar.cfm for anonymous crawlers, so we need the owner's say-so.
 *  2. Honours any `Crawl-delay` and never issues parallel requests.
 *  3. Caps detail-page requests via `ZENPLANNER_MAX_DETAIL_REQUESTS`.
 */
export async function scrapeClasses(options: ScrapeOptions = {}): Promise<{
  classes: NormalizedClass[];
  stats: FetchStats;
}> {
  const config = env.zenplanner;
  const stats: FetchStats = { requestCount: 0, warnings: [] };

  if (!config.scrapeEnabled) {
    throw new ScrapeDisabledError(
      "Scraping is disabled. The ZenPlanner site's robots.txt disallows /calendar.cfm, so the sync only runs " +
        "with the gym's explicit authorisation: set ZENPLANNER_SCRAPE_ENABLED=true (or supply partner API credentials).",
    );
  }

  const userAgent = config.userAgent;
  const robots = await fetchRobots(config.siteUrl, userAgent);
  if (!isPathAllowed(robots, "/calendar.cfm")) {
    stats.warnings.push(
      "robots.txt disallows /calendar.cfm for this user agent; proceeding only because ZENPLANNER_SCRAPE_ENABLED=true " +
        "(site-owner authorisation). Switch to the Daxko partner API when credentials are available.",
    );
  }

  const politeDelayMs = Math.max(config.requestDelayMs, (robots.crawlDelaySeconds ?? 0) * 1000);
  const now = options.now ?? new Date();
  const timeZone = env.gymTimezone;
  const today = toLocalDateString(now, timeZone);
  const monthsAhead = options.monthsAhead ?? config.monthsAhead;

  // ---- 1. Month grids -----------------------------------------------------
  const occurrences: MonthOccurrence[] = [];
  const [todayYear, todayMonth] = today.split("-").map(Number);

  for (let index = 0; index < monthsAhead; index += 1) {
    const monthIndex = todayMonth - 1 + index;
    const year = todayYear + Math.floor(monthIndex / 12);
    const month = (monthIndex % 12) + 1;
    const url = `${config.siteUrl}/calendar.cfm?date=${year}-${pad(month)}-01&view=MONTH`;

    if (index > 0) await sleep(politeDelayMs);
    const html = await getText(url, userAgent);
    stats.requestCount += 1;

    const parsed = parseMonthCalendar(html, { year, month });
    stats.warnings.push(...parsed.warnings);
    occurrences.push(...parsed.occurrences);
  }

  // Booking only cares about classes that haven't happened yet.
  const upcoming = occurrences
    .filter((occurrence) => occurrence.date >= today)
    .sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)));

  // ---- 2. Detail pages (optional, throttled) ------------------------------
  const wantDetails = options.fetchDetails ?? config.fetchDetails;
  const details = new Map<string, Awaited<ReturnType<typeof parseOccurrenceDetail>>>();

  if (wantDetails) {
    const budget = Math.min(upcoming.length, config.maxDetailRequests);
    if (budget < upcoming.length) {
      stats.warnings.push(
        `Detail fetch budget reached: enriched ${budget} of ${upcoming.length} classes (raise ZENPLANNER_MAX_DETAIL_REQUESTS).`,
      );
    }
    for (let index = 0; index < budget; index += 1) {
      const occurrence = upcoming[index];
      const url = `${config.siteUrl}/${occurrence.detailPath.replace(/^\/+/, "")}`;
      try {
        await sleep(politeDelayMs);
        const html = await getText(url, userAgent);
        stats.requestCount += 1;
        details.set(occurrence.sourceId, parseOccurrenceDetail(html));
      } catch (error) {
        stats.warnings.push(`Detail fetch failed for "${occurrence.name}" on ${occurrence.date}: ${String(error)}`);
      }
    }
  }

  // ---- 3. Normalise -------------------------------------------------------
  const classes: NormalizedClass[] = upcoming.map((occurrence, index) => {
    const detail = details.get(occurrence.sourceId);
    const startTime = detail?.startTime ?? occurrence.startTime;

    let endTime = detail?.endTime;
    if (!endTime) {
      const next = upcoming[index + 1];
      const cappedByNext =
        next && next.date === occurrence.date && next.startTime > startTime ? next.startTime : null;
      const defaultEnd = addMinutesToClockString(startTime, FALLBACK_DURATION_MINUTES);
      endTime = cappedByNext && cappedByNext < defaultEnd ? cappedByNext : defaultEnd;
    }

    return {
      sourceId: occurrence.sourceId,
      name: detail?.name || occurrence.name,
      description: detail?.description ?? "",
      instructor: detail?.instructor ?? "",
      location: detail?.location ?? "",
      date: detail?.date ?? occurrence.date,
      startTime,
      endTime,
      capacity: detail?.capacity ?? null,
      sourceUrl: `${config.siteUrl}/${occurrence.detailPath.replace(/^\/+/, "")}`,
    };
  });

  return { classes, stats };
}
