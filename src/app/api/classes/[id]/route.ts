import { ApiError, handle, jsonOk, objectId, parseBody, requireAdmin, requireStaff } from "@/lib/api";
import { audit } from "@/lib/audit";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { classUpdateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/classes/:id — one class (instructors and admins). */
export const GET = handle(async (_request: Request, context: RouteContext) => {
  await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const session = await ClassSession.findById(objectId(id, "class id")).lean();
  if (!session) throw new ApiError(404, "Class not found.");
  return jsonOk({ ...session, _id: String(session._id) });
});

/**
 * PATCH /api/classes/:id — admin edits (name, details, cancel/restore).
 * Edited details stick: the flag stops the next sync from overwriting them.
 */
export const PATCH = handle(async (request: Request, context: RouteContext) => {
  const viewer = await requireAdmin();
  const { id } = await context.params;
  const body = await parseBody(request, classUpdateSchema);

  const session = await ClassSession.findById(objectId(id, "class id"));
  if (!session) throw new ApiError(404, "Class not found.");
  const before = {
    name: session.name,
    location: session.location,
    cancelled: session.cancelled,
    assistantCapacity: session.assistantCapacity ?? null,
  };

  if (body.name !== undefined) {
    session.name = body.name;
    session.detailsOverridden = true;
  }
  if (body.description !== undefined) {
    session.description = body.description;
    session.detailsOverridden = true;
  }
  if (body.instructor !== undefined) {
    session.instructor = body.instructor;
    session.detailsOverridden = true;
  }
  if (body.location !== undefined) {
    session.location = body.location;
    session.detailsOverridden = true;
  }
  if (body.cancelled !== undefined) session.cancelled = body.cancelled;
  if (body.assistantCapacity !== undefined) session.assistantCapacity = body.assistantCapacity;

  await session.save();
  const after = {
    name: session.name,
    location: session.location,
    cancelled: session.cancelled,
    assistantCapacity: session.assistantCapacity ?? null,
  };
  const action =
    before.cancelled !== after.cancelled ? (after.cancelled ? "class.cancel" : "class.restore") : "class.update";
  await audit({ actor: viewer, action, cls: session, before, after });
  return jsonOk({ _id: String(session._id), cancelled: session.cancelled });
});

/**
 * DELETE /api/classes/:id — cancel a class. Nothing is deleted for good: the
 * class, who taught it and any attendance stay on record, and an admin can
 * restore it.
 */
export const DELETE = handle(async (_request: Request, context: RouteContext) => {
  const viewer = await requireAdmin();
  const { id } = await context.params;
  const session = await ClassSession.findById(objectId(id, "class id"));
  if (!session) throw new ApiError(404, "Class not found.");
  if (!session.cancelled) {
    session.cancelled = true;
    await session.save();
    await audit({ actor: viewer, action: "class.cancel", cls: session, before: { cancelled: false }, after: { cancelled: true } });
  }
  return jsonOk({ deleted: false, cancelled: true });
});
