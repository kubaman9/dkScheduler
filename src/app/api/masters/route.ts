import { Types } from "mongoose";
import { handle, isAdminUser, jsonOk, parseQuery, requireMember } from "@/lib/api";
import { hasRole } from "@/lib/roles";
import { getMastersRequirement, loadMastersProgress, monthRange } from "@/lib/masters";
import { mastersQuerySchema } from "@/lib/validation";

/**
 * GET /api/masters — Masters Club assists for a month against the monthly
 * requirement. Admins see every member; a member sees only themselves.
 */
export const GET = handle(async (request: Request) => {
  const viewer = await requireMember();
  const query = parseQuery(request, mastersQuerySchema);
  const range = monthRange(new Date(), query.offset);
  const required = await getMastersRequirement();
  // ?scope=me lets an admin who is also in the Masters Club see just their own progress.
  const mine = new URL(request.url).searchParams.get("scope") === "me";
  const scope = isAdminUser(viewer) && !mine ? "all" : [new Types.ObjectId(viewer.id)];
  const allowed = isAdminUser(viewer) || hasRole(viewer.roles, "masters");
  const members = allowed ? await loadMastersProgress(range, required, scope) : [];
  return jsonOk({ month: range.month, label: range.label, required, members });
});
