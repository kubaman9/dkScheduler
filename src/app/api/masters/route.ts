import { Types } from "mongoose";
import { handle, jsonOk, parseQuery, requireMember } from "@/lib/api";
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
  const scope = viewer.role === "admin" ? "all" : [new Types.ObjectId(viewer.id)];
  const members = viewer.role === "staff" ? [] : await loadMastersProgress(range, required, scope);
  return jsonOk({ month: range.month, label: range.label, required, members });
});
