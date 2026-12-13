import { Types } from "mongoose";
import { env } from "../env";
import { dbConnect } from "../mongodb";
import { ClassSession } from "../models/ClassSession";
import { SyncLog } from "../models/SyncLog";
import { addDaysToDateString, localDateTimeToUtc, localDayOfWeek, toLocalDateString } from "../time";
import type { NormalizedClass } from "../zenplanner/types";
import { reconcileMissing, upsertClasses } from "../zenplanner/sync";
import { parseWeeklySchedule, sameClassName, withEndTimes, type WeeklyEntry } from "./schedule";
import { SAVED_TIMETABLE, SAVED_TIMETABLE_DATE } from "./saved-timetable";

export type WebsiteSyncResult = {
  status: "success" | "partial" | "failed";
  strategy: "website";
  /** "live" when the website was read just now, "saved" when it couldn't be and the saved copy was used. */
  timetable: "live" | "saved";
  /** Distinct class times on the website's weekly timetable. */
  weeklySlots: number;
  /** Occurrences from today through the end of next week. */
  classesFound: number;
  created: number;
  updated: number;
  unchanged: number;
  /** Already on the schedule from another source, so left alone. */
  alreadyScheduled: number;
  cancelled: number;
  from: string;
  to: string;
  warnings: string[];
  error?: string;
  durationMs: number;
  preview?: Array<{ date: string; startTime: string; endTime: string; name: string }>;
};

export type WebsiteSyncOptions = {
  trigger?: "cron" | "admin" | "cli";
  triggeredBy?: string | null;
  /** Read and parse only; write nothing. */
  dryRun?: boolean;
  now?: Date;
  fetchImpl?: typeof fetch;
  /** Use the saved copy of the timetable when the website can't be read (default true). */
  allowSaved?: boolean;
};

export async function fetchSchedulePage(fetchImpl: typeof fetch = fetch): Promise<string> {
  const response = await fetchImpl(env.websiteScheduleUrl, {
    headers: {
      "user-agent": "DKSchedulerBot/1.0 (class schedule sync)",
      accept: "text/html,application/xhtml+xml",
    },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok) {
    const server = response.headers.get("server");
    const blocked = response.headers.get("cf-mitigated");
    const detail = [server ? `server: ${server}` : "", blocked ? `blocked by: ${blocked}` : ""].filter(Boolean).join(", ");
    throw new Error(`DK's schedule page answered ${response.status}${detail ? ` (${detail})` : ""}.`);
  }
  return response.text();
}

/** Turn the weekly timetable into dated classes from `fromDate` to `toDate`. */
export function buildOccurrences(
  entries: WeeklyEntry[],
  fromDate: string,
  toDate: string,
  timeZone: string,
  now: Date,
): NormalizedClass[] {
  const timed = withEndTimes(entries);
  const out: NormalizedClass[] = [];
  for (let date = fromDate; date <= toDate; date = addDaysToDateString(date, 1)) {
    const dow = localDayOfWeek(localDateTimeToUtc(date, "12:00", timeZone), timeZone);
    for (const entry of timed) {
      if (entry.dayOfWeek !== dow) continue;
      if (localDateTimeToUtc(date, entry.endTime, timeZone) <= now) continue;
      const slug = entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      out.push({
        sourceId: `web-${date}-${entry.startTime}-${slug}`,
        name: entry.name,
        description: "From DK Fitness Arts' weekly class schedule.",
        date,
        startTime: entry.startTime,
        endTime: entry.endTime,
        capacity: entry.capacity,
        sourceUrl: env.websiteScheduleUrl,
      });
    }
  }
  return out;
}

/** This week (from today) through the end of next week, Monday-to-Sunday weeks. */
export function syncWindow(now: Date, timeZone: string): { from: string; to: string } {
  const today = toLocalDateString(now, timeZone);
  const dow = localDayOfWeek(now, timeZone);
  return { from: today, to: addDaysToDateString(today, ((7 - dow) % 7) + 7) };
}

/**
 * Sync classes from the gym's public schedule page. Classes already on the
 * schedule at the same time from another source (ZenPlanner, demo data or a
 * custom class) are left as they are, so nothing shows up twice.
 */
export async function runWebsiteSync(options: WebsiteSyncOptions = {}): Promise<WebsiteSyncResult> {
  const startedAt = options.now ?? new Date();
  const timeZone = env.gymTimezone;
  const { from, to } = syncWindow(startedAt, timeZone);
  const base = { strategy: "website" as const, timetable: "live" as "live" | "saved", from, to, created: 0, updated: 0, unchanged: 0, alreadyScheduled: 0, cancelled: 0 };

  if (!options.dryRun) await dbConnect();
  const log = options.dryRun
    ? null
    : await SyncLog.create({
        ranAt: startedAt,
        trigger: options.trigger ?? "admin",
        triggeredBy: options.triggeredBy ? new Types.ObjectId(String(options.triggeredBy)) : null,
        strategy: "website",
        status: "failed",
      });

  try {
    const warnings: string[] = [];
    let entries: WeeklyEntry[];
    try {
      const html = await fetchSchedulePage(options.fetchImpl);
      entries = parseWeeklySchedule(html);
      if (entries.length === 0) {
        throw new Error("Couldn't find the weekly timetable on DK's schedule page. Its layout may have changed.");
      }
    } catch (readError) {
      if (options.allowSaved === false) throw readError;
      const reason = readError instanceof Error ? readError.message : String(readError);
      console.warn("[website-sync] using saved timetable:", reason);
      entries = SAVED_TIMETABLE;
      base.timetable = "saved";
      warnings.push(`${reason} Used the timetable saved from the site on ${SAVED_TIMETABLE_DATE} instead.`);
    }
    const occurrences = buildOccurrences(entries, from, to, timeZone, startedAt);

    if (options.dryRun) {
      return {
        ...base,
        status: warnings.length > 0 ? "partial" : "success",
        weeklySlots: entries.length,
        classesFound: occurrences.length,
        warnings,
        durationMs: Date.now() - startedAt.getTime(),
        preview: occurrences.map((o) => ({ date: o.date, startTime: o.startTime, endTime: o.endTime, name: o.name })),
      };
    }

    // Skip occurrences that another source already has at the same start time.
    const windowStart = localDateTimeToUtc(from, "00:00", timeZone);
    const windowEnd = localDateTimeToUtc(addDaysToDateString(to, 1), "00:00", timeZone);
    const others = await ClassSession.find({
      source: { $ne: "website" },
      startsAt: { $gte: windowStart, $lt: windowEnd },
    })
      .select("name startsAt")
      .lean();
    const fresh = occurrences.filter((occurrence) => {
      const startsAt = localDateTimeToUtc(occurrence.date, occurrence.startTime, timeZone).getTime();
      return !others.some((other) => other.startsAt.getTime() === startsAt && sameClassName(other.name, occurrence.name));
    });
    const alreadyScheduled = occurrences.length - fresh.length;

    const upserted = await upsertClasses(fresh, "website", startedAt);
    const cancelled = await reconcileMissing("website", startedAt, windowEnd);
    warnings.push(...upserted.warnings);
    if (cancelled > 0) warnings.push(`${cancelled} class(es) are no longer on the website and were marked cancelled.`);

    const finishedAt = new Date();
    const result: WebsiteSyncResult = {
      ...base,
      status: warnings.length > 0 ? "partial" : "success",
      weeklySlots: entries.length,
      classesFound: occurrences.length,
      created: upserted.created,
      updated: upserted.updated,
      unchanged: upserted.unchanged,
      alreadyScheduled,
      cancelled,
      warnings,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    };

    await SyncLog.findByIdAndUpdate(log!._id, {
      $set: {
        status: result.status,
        finishedAt,
        durationMs: result.durationMs,
        classesFound: result.classesFound,
        classesCreated: result.created,
        classesUpdated: result.updated,
        classesUnchanged: result.unchanged + alreadyScheduled,
        requestCount: 1,
        warnings: [
          `${entries.length} weekly class times (${base.timetable === "saved" ? "saved copy" : "read from the website"}); ${from} to ${to}.`,
          ...(alreadyScheduled > 0 ? [`${alreadyScheduled} were already on the schedule and left as they are.`] : []),
          ...warnings,
        ].slice(0, 50),
      },
    });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const finishedAt = new Date();
    if (log) {
      await SyncLog.findByIdAndUpdate(log._id, {
        $set: { status: "failed", finishedAt, durationMs: finishedAt.getTime() - startedAt.getTime(), requestCount: 1, error: message.slice(0, 2000) },
      });
    }
    console.error("[website-sync] failed", error);
    return {
      ...base,
      status: "failed",
      weeklySlots: 0,
      classesFound: 0,
      warnings: [],
      error: message,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    };
  }
}
