import { timingSafeEqual } from "node:crypto";
import { handle, jsonError, jsonOk } from "@/lib/api";
import { seedDemoData } from "@/lib/demo";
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
 * only ever touches records tagged as demo data.
 */
export const GET = handle(async (request: Request) => {
  if (!authorized(request)) return jsonError(401, "Unauthorized.");
  if (!env.demoMode) return jsonError(404, "Demo mode is off.");
  const result = await seedDemoData();
  return jsonOk({ status: "reset", ...result });
});
