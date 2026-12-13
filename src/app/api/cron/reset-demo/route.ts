import { timingSafeEqual } from "node:crypto";
import { handle, jsonError, jsonOk } from "@/lib/api";
import { demoDataMissing, seedDemoData } from "@/lib/demo";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = env.cronSecret;
  if (!secret) return process.env.NODE_ENV !== "production";
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * GET /api/cron/reset-demo — daily Vercel cron that puts the public demo back
 * to its starting state. Does nothing unless NEXT_PUBLIC_DEMO_MODE is on, and
 * only ever touches records tagged as demo data. Without the cron secret it
 * will only fill a demo that is empty or out of date.
 */
export const GET = handle(async (request: Request) => {
  if (!env.demoMode) return jsonError(404, "Demo mode is off.");
  if (authorized(request)) {
    const result = await seedDemoData();
    return jsonOk({ status: "reset", ...result });
  }
  // Without the cron secret, the only thing allowed is filling an empty demo,
  // so a fresh deploy can load its sample data. An existing demo is left alone.
  if (await demoDataMissing()) {
    const result = await seedDemoData();
    return jsonOk({ status: "seeded", ...result });
  }
  return jsonError(401, "Unauthorized.");
});
