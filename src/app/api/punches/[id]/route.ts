import { ApiError, handle, jsonOk, objectId, parseBody, requireAdmin } from "@/lib/api";
import { Punch } from "@/lib/models/Punch";
import { punchUpdateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * PATCH /api/punches/:id — admin correction.
 * The original timestamp is preserved on first edit and every change is
 * appended to `edits`, so payroll can always see what was changed and by whom.
 */
export const PATCH = handle(async (request: Request, context: RouteContext) => {
  const actor = await requireAdmin();
  const { id } = await context.params;
  const body = await parseBody(request, punchUpdateSchema);

  const punch = await Punch.findOne({ _id: objectId(id, "punch id"), deletedAt: null });
  if (!punch) throw new ApiError(404, "Punch not found.");

  const actorId = objectId(actor.id, "actor");
  const edits: Array<Record<string, unknown>> = [];
  const record = (field: string, from: unknown, to: unknown) => {
    edits.push({
      field,
      from: from instanceof Date ? from.toISOString() : String(from ?? ""),
      to: to instanceof Date ? to.toISOString() : String(to ?? ""),
      reason: body.reason ?? "",
      editedBy: actorId,
      editedByName: actor.name ?? "",
      editedAt: new Date(),
    });
  };

  if (body.timestamp) {
    const next = new Date(body.timestamp);
    if (Number.isNaN(next.getTime())) throw new ApiError(400, "Invalid timestamp.");
    if (next.getTime() !== punch.timestamp.getTime()) {
      if (!punch.originalTimestamp) punch.originalTimestamp = punch.timestamp;
      record("timestamp", punch.timestamp, next);
      punch.timestamp = next;
    }
  }
  if (body.type && body.type !== punch.type) {
    record("type", punch.type, body.type);
    punch.type = body.type;
  }
  if (body.location !== undefined && body.location !== punch.location) {
    record("location", punch.location, body.location);
    punch.location = body.location;
  }
  if (body.note !== undefined && body.note !== punch.note) {
    record("note", punch.note, body.note);
    punch.note = body.note;
  }

  if (edits.length === 0) {
    return jsonOk({ _id: String(punch._id), unchanged: true });
  }

  punch.edits.push(...(edits as never[]));
  punch.editedBy = actorId;
  punch.editedAt = new Date();
  await punch.save();

  return jsonOk({
    _id: String(punch._id),
    type: punch.type,
    timestamp: punch.timestamp,
    originalTimestamp: punch.originalTimestamp,
    edits: punch.edits,
  });
});

/**
 * DELETE /api/punches/:id — soft delete so the audit trail survives.
 * `?reason=` is recorded alongside the deletion.
 */
export const DELETE = handle(async (request: Request, context: RouteContext) => {
  const actor = await requireAdmin();
  const { id } = await context.params;
  const reason = new URL(request.url).searchParams.get("reason") ?? "";

  const punch = await Punch.findOne({ _id: objectId(id, "punch id"), deletedAt: null });
  if (!punch) throw new ApiError(404, "Punch not found.");

  const actorId = objectId(actor.id, "actor");
  punch.deletedAt = new Date();
  punch.deletedBy = actorId;
  punch.edits.push({
    field: "deleted",
    from: punch.timestamp.toISOString(),
    to: "",
    reason: reason.slice(0, 500),
    editedBy: actorId,
    editedByName: actor.name ?? "",
    editedAt: new Date(),
  } as never);
  await punch.save();

  return jsonOk({ _id: String(punch._id), deleted: true });
});
