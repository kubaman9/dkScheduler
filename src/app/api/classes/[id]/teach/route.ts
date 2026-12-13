import { ApiError, handle, jsonOk, objectId, parseBody, requireStaff } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { findTeacher } from "@/lib/teaching";
import { teachSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/classes/:id/teach — sign up to teach a class.
 * Instructors can pick up a class nobody is teaching yet. Admins can pass
 * `teacherId` to assign (or reassign) any active instructor.
 */
export const POST = handle(async (request: Request, context: Context) => {
  const viewer = await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  // An empty body means "me".
  const hasBody = (request.headers.get("content-length") ?? "0") !== "0" || request.headers.has("content-type");
  const body = hasBody ? await parseBody(request, teachSchema) : {};

  const wantsOther = body.teacherId && body.teacherId !== viewer.id;
  if (wantsOther && viewer.role !== "admin") {
    throw new ApiError(403, "Only admins can assign other instructors.");
  }
  const teacherId = objectId(body.teacherId ?? viewer.id, "teacherId");
  const teacher = await findTeacher(teacherId);

  const existing = await ClassSession.findById(classId).select("teacherId cancelled endsAt").lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (existing.cancelled) throw new ApiError(409, "That class is cancelled.");
  if (existing.teacherId && existing.teacherId.equals(teacherId)) {
    return jsonOk({ _id: id, teacher: { id: String(teacher._id), name: teacher.name } });
  }

  const filter: Record<string, unknown> = { _id: classId, cancelled: { $ne: true } };
  if (viewer.role !== "admin") {
    // Instructors only claim open, upcoming classes, and the claim is atomic.
    if (existing.endsAt < new Date()) throw new ApiError(409, "That class is already over.");
    filter.teacherId = null;
  }

  const updated = await ClassSession.findOneAndUpdate(
    filter,
    { $set: { teacherId, instructor: teacher.name } },
    { new: true },
  ).lean();
  if (!updated) throw new ApiError(409, "Someone else is already teaching that class.");

  return jsonOk({ _id: String(updated._id), teacher: { id: String(teacher._id), name: teacher.name } });
});

/** DELETE /api/classes/:id/teach — stop teaching (the teacher themself, or an admin). */
export const DELETE = handle(async (_request: Request, context: Context) => {
  const viewer = await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const classId = objectId(id, "class id");

  const existing = await ClassSession.findById(classId).select("teacherId endsAt").lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (!existing.teacherId) return jsonOk({ _id: id, teacher: null });

  if (viewer.role !== "admin") {
    if (String(existing.teacherId) !== viewer.id) throw new ApiError(403, "You aren't teaching that class.");
    if (existing.endsAt < new Date()) throw new ApiError(409, "That class is already over.");
  }

  await ClassSession.updateOne(
    { _id: classId, teacherId: existing.teacherId },
    { $set: { teacherId: null, instructor: "" } },
  );
  return jsonOk({ _id: id, teacher: null });
});
