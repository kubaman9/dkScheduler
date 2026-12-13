import { ApiError, handle, jsonOk, objectId, parseBody, requireAdmin, requireStaff } from "@/lib/api";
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
  await requireAdmin();
  const { id } = await context.params;
  const body = await parseBody(request, classUpdateSchema);

  const session = await ClassSession.findById(objectId(id, "class id"));
  if (!session) throw new ApiError(404, "Class not found.");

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

  await session.save();
  return jsonOk({ _id: String(session._id), cancelled: session.cancelled });
});

/**
 * DELETE /api/classes/:id — remove a class an admin added by hand.
 * Synced classes are cancelled instead so the next sync doesn't bring them back.
 */
export const DELETE = handle(async (_request: Request, context: RouteContext) => {
  await requireAdmin();
  const { id } = await context.params;
  const session = await ClassSession.findById(objectId(id, "class id"));
  if (!session) throw new ApiError(404, "Class not found.");

  if (session.source === "manual") {
    await session.deleteOne();
    return jsonOk({ deleted: true });
  }

  session.cancelled = true;
  await session.save();
  return jsonOk({ deleted: false, cancelled: true });
});
