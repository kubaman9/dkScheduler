import { timingSafeEqual } from "node:crypto";
import { handle, jsonError, jsonOk } from "@/lib/api";
import { runSync } from "@/lib/zenplanner/sync";
import { runWebsiteSync } from "@/lib/website/sync";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = env.cronSecret;
  // Without a secret configured, only allow it in local development.
  if (!secret) return process.env.NODE_ENV !== "production";

  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * GET /api/cron/sync-classes — invoked by the Vercel cron defined in
 * vercel.json. Vercel sends `Authorization: Bearer $CRON_SECRET`.
 */
export const GET = handle(async (request: Request) => {
  if (!authorized(request)) {
    return jsonError(401, "Unauthorized.");
  }

  // The public website timetable runs first: it needs no credentials.
  const website = await runWebsiteSync({ trigger: "cron" });
  const result = await runSync({ trigger: "cron" });
  return jsonOk({ ...result, website }, result.status === "failed" && website.status === "failed" ? 502 : 200);
});
