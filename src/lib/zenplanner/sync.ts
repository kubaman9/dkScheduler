import { Types } from "mongoose";
import { env } from "../env";
import { dbConnect } from "../mongodb";
import { ClassSession } from "../models/ClassSession";
import { SyncLog } from "../models/SyncLog";
import { localDateTimeToUtc, localDayOfWeek } from "../time";
import { ApiNotConfiguredError, fetchClassesFromApi } from "./api";
import { ScrapeDisabledError, scrapeClasses } from "./scraper";
import type { NormalizedClass, SyncResult } from "./types";

export type RunSyncOptions = {
  trigger?: "cron" | "admin" | "cli";
  triggeredBy?: string | Types.ObjectId | null;
  /** Force a strategy instead of "API if configured, else scrape". */
  strategy?: "api" | "scrape" | "auto";
  now?: Date;
};

/**
 * Upsert normalized classes, keeping admin overrides intact.
 * Exported separately so a manual/CSV import can reuse it.
 */
export async function upsertClasses(
  classes: NormalizedClass[],
  source: "zenplanner-api" | "zenplanner-scrape" | "website",
  runStartedAt: Date,
): Promise<{ created: number; updated: number; unchanged: number; warnings: string[] }> {
  const timeZone = env.gymTimezone;
  const warnings: string[] = [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const item of classes) {
    if (item.endTime <= item.startTime) {
      warnings.push(`"${item.name}" on ${item.date} has end time ${item.endTime} at or before ${item.startTime}; ` + "treating it as a 60 minute class.");
    }

    const startsAt = localDateTimeToUtc(item.date, item.startTime, timeZone);
    const endsAt =
      item.endTime > item.startTime
        ? localDateTimeToUtc(item.date, item.endTime, timeZone)
        : new Date(startsAt.getTime() + 60 * 60_000);

    const existing = await ClassSession.findOne({ sourceId: item.sourceId });

    if (!existing) {
      await ClassSession.create({
        sourceId: item.sourceId,
        source,
        name: item.name,
        description: item.description ?? "",
        instructor: item.instructor ?? "",
        location: item.location ?? "",
        startsAt,
        endsAt,
        date: item.date,
        startTime: item.startTime,
        endTime: item.endTime > item.startTime ? item.endTime : item.startTime,
        dayOfWeek: localDayOfWeek(startsAt, timeZone),
        timezone: timeZone,
        maxCapacity: item.capacity ?? env.defaultClassCapacity,
        sourceCapacity: item.capacity ?? null,
        cancelled: item.cancelled ?? false,
        lastSeenAt: runStartedAt,
        lastSyncedAt: runStartedAt,
        sourceUrl: item.sourceUrl ?? "",
      });
      created += 1;
      continue;
    }

    let changed = false;
    const set = (field: string, value: unknown) => {
      const current = (existing as unknown as Record<string, unknown>)[field];
      const before = current instanceof Date ? current.getTime() : current;
      const after = value instanceof Date ? value.getTime() : value;
      if (before !== after) {
        (existing as unknown as Record<string, unknown>)[field] = value;
        changed = true;
      }
    };

    // Timing always tracks the source — that's the whole point of the sync.
    set("startsAt", startsAt);
    set("endsAt", endsAt);
    set("date", item.date);
    set("startTime", item.startTime);
    set("endTime", item.endTime > item.startTime ? item.endTime : existing.endTime);
    set("dayOfWeek", localDayOfWeek(startsAt, timeZone));
    set("timezone", timeZone);
    set("source", source);
    set("cancelled", item.cancelled ?? existing.cancelled);
    if (item.sourceUrl) set("sourceUrl", item.sourceUrl);

    if (!existing.detailsOverridden) {
      set("name", item.name);
      if (item.description) set("description", item.description);
      // Once a staff member signs up to teach, their name wins over the source.
      if (item.instructor && !existing.teacherId) set("instructor", item.instructor);
      if (item.location) set("location", item.location);
    }

    if (item.capacity !== null && item.capacity !== undefined) {
      set("sourceCapacity", item.capacity);
      if (!existing.capacityOverridden) set("maxCapacity", item.capacity);
    }

    existing.lastSeenAt = runStartedAt;
    existing.lastSyncedAt = runStartedAt;
    await existing.save();

    if (changed) updated += 1;
    else unchanged += 1;
  }

  return { created, updated, unchanged, warnings };
}

/**
 * Mark future synced classes that vanished from the source as cancelled, so
 * members stop seeing classes the gym removed. Manual classes are untouched.
 */
export async function reconcileMissing(
  source: "zenplanner-api" | "zenplanner-scrape" | "website",
  runStartedAt: Date,
  windowEnd: Date,
): Promise<number> {
  const result = await ClassSession.updateMany(
    {
      source,
      cancelled: false,
      startsAt: { $gte: runStartedAt, $lte: windowEnd },
      lastSeenAt: { $lt: runStartedAt },
    },
    { $set: { cancelled: true, lastSyncedAt: runStartedAt } },
  );
  return result.modifiedCount ?? 0;
}

/**
 * Run a full sync and record a `syncLogs` entry either way — a failed sync
 * that leaves no trace is how a broken scraper goes unnoticed for a month.
 */
export async function runSync(options: RunSyncOptions = {}): Promise<SyncResult> {
  await dbConnect();

  const startedAt = options.now ?? new Date();
  const trigger = options.trigger ?? "cron";
  const strategyChoice = options.strategy ?? "auto";
  const useApi =
    strategyChoice === "api" || (strategyChoice === "auto" && env.zenplanner.hasApiCredentials);

  const log = await SyncLog.create({
    ranAt: startedAt,
    trigger,
    triggeredBy: options.triggeredBy ? new Types.ObjectId(String(options.triggeredBy)) : null,
    strategy: useApi ? "zenplanner-api" : "zenplanner-scrape",
    status: "failed",
  });

  const source = useApi ? "zenplanner-api" : "zenplanner-scrape";
  const windowEnd = new Date(startedAt.getTime() + env.zenplanner.monthsAhead * 31 * 86_400_000);

  try {
    const fetched = useApi
      ? await fetchClassesFromApi({ from: startedAt, to: windowEnd })
      : await scrapeClasses({ now: startedAt });

    const upserted = await upsertClasses(fetched.classes, source, startedAt);
    const cancelledCount = await reconcileMissing(source, startedAt, windowEnd);

    const warnings = [...fetched.stats.warnings, ...upserted.warnings];
    if (cancelledCount > 0) {
      warnings.push(`${cancelledCount} class(es) no longer appear in the source calendar and were marked cancelled.`);
    }

    const status: SyncResult["status"] =
      fetched.classes.length === 0 ? "partial" : warnings.length > 0 ? "partial" : "success";

    const finishedAt = new Date();
    const result: SyncResult = {
      status,
      strategy: source,
      classesFound: fetched.classes.length,
      created: upserted.created,
      updated: upserted.updated,
      unchanged: upserted.unchanged,
      requestCount: fetched.stats.requestCount,
      warnings,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    };

    await SyncLog.findByIdAndUpdate(log._id, {
      $set: {
        status,
        finishedAt,
        durationMs: result.durationMs,
        classesFound: result.classesFound,
        classesCreated: result.created,
        classesUpdated: result.updated,
        classesUnchanged: result.unchanged,
        requestCount: result.requestCount,
        // Keep the log document small even if a parse goes badly wrong.
        warnings: warnings.slice(0, 50),
      },
    });

    return result;
  } catch (error) {
    const skipped = error instanceof ScrapeDisabledError || error instanceof ApiNotConfiguredError;
    const message = error instanceof Error ? error.message : String(error);
    const finishedAt = new Date();

    await SyncLog.findByIdAndUpdate(log._id, {
      $set: {
        status: skipped ? "skipped" : "failed",
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        error: message.slice(0, 2000),
      },
    });

    if (!skipped) console.error("[sync] failed", error);

    return {
      status: skipped ? "skipped" : "failed",
      strategy: source,
      classesFound: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      requestCount: 0,
      warnings: [],
      error: message,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
    };
  }
}
