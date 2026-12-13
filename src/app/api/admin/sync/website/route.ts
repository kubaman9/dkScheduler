import { handle, jsonOk, requireAdmin } from "@/lib/api";
import { runWebsiteSync } from "@/lib/website/sync";

export const maxDuration = 60;

/**
 * POST /api/admin/sync/website — pull this week's and next week's classes from
 * DK's public schedule page. Send `{ "dryRun": true }` to preview without saving.
 */
export const POST = handle(async (request: Request) => {
  const actor = await requireAdmin();
  let dryRun = false;
  try {
    const body = (await request.json()) as { dryRun?: unknown };
    dryRun = body?.dryRun === true;
  } catch {
    // No body: a real sync.
  }
  const result = await runWebsiteSync({ trigger: "admin", triggeredBy: actor.id, dryRun });
  return jsonOk(result, result.status === "failed" ? 502 : 200);
});
