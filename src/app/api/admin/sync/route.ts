import { handle, jsonOk, requireAdmin } from "@/lib/api";
import { SyncLog } from "@/lib/models/SyncLog";
import { runSync } from "@/lib/zenplanner/sync";
import { env } from "@/lib/env";

// A scrape with detail fetches can take a while; ask Vercel for the headroom.
export const maxDuration = 300;

/** GET /api/admin/sync — recent sync runs plus the current configuration. */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  const limit = Math.min(50, Number(new URL(request.url).searchParams.get("limit") ?? 20) || 20);

  const logs = await SyncLog.find().sort({ ranAt: -1 }).limit(limit).lean();

  return jsonOk({
    config: {
      strategy: env.zenplanner.hasApiCredentials ? "zenplanner-api" : "zenplanner-scrape",
      apiConfigured: env.zenplanner.hasApiCredentials,
      scrapeEnabled: env.zenplanner.scrapeEnabled,
      siteUrl: env.zenplanner.siteUrl,
      monthsAhead: env.zenplanner.monthsAhead,
      fetchDetails: env.zenplanner.fetchDetails,
      timezone: env.gymTimezone,
      cronConfigured: Boolean(env.cronSecret),
    },
    logs: logs.map((log) => ({
      _id: String(log._id),
      ranAt: log.ranAt,
      finishedAt: log.finishedAt,
      durationMs: log.durationMs,
      status: log.status,
      strategy: log.strategy,
      trigger: log.trigger,
      classesFound: log.classesFound,
      classesCreated: log.classesCreated,
      classesUpdated: log.classesUpdated,
      classesUnchanged: log.classesUnchanged,
      requestCount: log.requestCount,
      warnings: log.warnings ?? [],
      error: log.error ?? "",
    })),
  });
});

/** POST /api/admin/sync — run the sync now. */
export const POST = handle(async () => {
  const actor = await requireAdmin();
  const result = await runSync({ trigger: "admin", triggeredBy: actor.id });
  return jsonOk(result, result.status === "failed" ? 502 : 200);
});
