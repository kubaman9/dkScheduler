import { handle, jsonOk, objectId, parseQuery, requireAdmin } from "@/lib/api";
import { AuditLog } from "@/lib/models/AuditLog";
import { historyQuerySchema } from "@/lib/validation";

const KIND_PREFIX: Record<string, string> = {
  teach: "^teach\\.",
  coverage: "^coverage\\.",
  assist: "^assist\\.",
  attendance: "^attendance\\.",
  class: "^class\\.",
  people: "^(user|settings)\\.",
};

/** GET /api/admin/history — the audit log, newest first. */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  const query = parseQuery(request, historyQuerySchema);
  const filter: Record<string, unknown> = {};
  if (query.kind !== "all") filter.action = { $regex: KIND_PREFIX[query.kind] };
  if (query.person) {
    const person = objectId(query.person, "person");
    filter.$or = [{ actorId: person }, { targetUserId: person }];
  }
  if (query.before) filter.at = { $lt: new Date(query.before) };
  const entries = await AuditLog.find(filter).sort({ at: -1 }).limit(query.limit).lean();
  return jsonOk({
    entries: entries.map((e) => ({
      _id: String(e._id),
      at: e.at.toISOString(),
      action: e.action,
      actorName: e.actorName,
      targetName: e.targetName,
      classLabel: e.classLabel,
      before: e.before,
      after: e.after,
      reason: e.reason,
    })),
  });
});
