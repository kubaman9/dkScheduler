import { ApiError, handle, isAdminUser, jsonOk, objectId, parseBody, requireStaff } from "@/lib/api";
import { audit } from "@/lib/audit";
import { assertNoClash } from "@/lib/conflicts";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { getRules, insideWindow } from "@/lib/rules";
import { findTeacher } from "@/lib/teaching";
import { teachSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

const CLASS_FIELDS = "name date startTime teacherId cancelled startsAt endsAt coverageRequest";

/**
 * POST /api/classes/:id/teach — sign up to teach a class.
 * Instructors can pick up a class nobody is teaching yet. Admins can pass
 * `teacherId` to assign (or reassign) any active instructor. Nobody can be
 * booked into two overlapping classes, in any role.
 */
export const POST = handle(async (request: Request, context: Context) => {
  const viewer = await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  // An empty body means "me".
  const hasBody = (request.headers.get("content-length") ?? "0") !== "0" || request.headers.has("content-type");
  const body = hasBody ? await parseBody(request, teachSchema) : {};
  const admin = isAdminUser(viewer);

  const wantsOther = body.teacherId && body.teacherId !== viewer.id;
  if (wantsOther && !admin) {
    throw new ApiError(403, "Only admins can assign other instructors.");
  }
  const teacherId = objectId(body.teacherId ?? viewer.id, "teacherId");
  const teacher = await findTeacher(teacherId);

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (existing.cancelled) throw new ApiError(409, "That class is cancelled.");
  if (existing.teacherId && existing.teacherId.equals(teacherId)) {
    return jsonOk({ _id: id, teacher: { id: String(teacher._id), name: teacher.name } });
  }

  const filter: Record<string, unknown> = { _id: classId, cancelled: { $ne: true } };
  if (!admin) {
    // Instructors only claim open, upcoming classes, and the claim is atomic.
    if (existing.endsAt < new Date()) throw new ApiError(409, "That class is already over.");
    if (existing.teacherId) {
      throw new ApiError(
        409,
        existing.coverageRequest
          ? "Someone is teaching that class. Use Cover this to take it over."
          : "Someone else is already teaching that class.",
      );
    }
    filter.teacherId = null;
  }
  await assertNoClash(teacherId, teacher.name, existing, !wantsOther);

  // Assigning someone settles any open cover request.
  const updated = await ClassSession.findOneAndUpdate(
    filter,
    { $set: { teacherId, instructor: teacher.name, coverageRequest: null } },
    { new: true },
  ).lean();
  if (!updated) throw new ApiError(409, "Someone else is already teaching that class.");

  let previousName = "";
  if (existing.teacherId) {
    previousName = (await User.findById(existing.teacherId).select("name").lean())?.name ?? "";
  }
  await audit({
    actor: viewer,
    action: wantsOther ? "teach.assign" : "teach.signup",
    cls: existing,
    target: teacher,
    before: { teacher: previousName || null, coverRequested: Boolean(existing.coverageRequest) },
    after: { teacher: teacher.name },
  });

  return jsonOk({ _id: String(updated._id), teacher: { id: String(teacher._id), name: teacher.name } });
});

/**
 * DELETE /api/classes/:id/teach — stop teaching.
 * An instructor can drop on their own until the no-drop window (48 hours by
 * default). Inside it they ask for cover and stay assigned until someone
 * accepts or an admin approves. Admins can always unassign.
 */
export const DELETE = handle(async (request: Request, context: Context) => {
  const viewer = await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const reason = (new URL(request.url).searchParams.get("reason") ?? "").slice(0, 500);
  const admin = isAdminUser(viewer);

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (!existing.teacherId) return jsonOk({ _id: id, teacher: null });

  if (!admin) {
    if (String(existing.teacherId) !== viewer.id) throw new ApiError(403, "You aren't teaching that class.");
    if (existing.endsAt < new Date()) throw new ApiError(409, "That class is already over.");
    const rules = await getRules();
    if (insideWindow(existing.startsAt, rules.instructorDropHours)) {
      throw new ApiError(
        409,
        `This class starts within ${rules.instructorDropHours} hours, so you can't drop it. Ask for cover instead, and you stay on it until someone takes it or an admin approves.`,
        { code: "inside-window", windowHours: rules.instructorDropHours },
      );
    }
  }

  const result = await ClassSession.updateOne(
    { _id: classId, teacherId: existing.teacherId },
    { $set: { teacherId: null, instructor: "", coverageRequest: null } },
  );
  if (result.modifiedCount) {
    const teacher = await User.findById(existing.teacherId).select("name").lean();
    await audit({
      actor: viewer,
      action: admin && String(existing.teacherId) !== viewer.id ? "teach.unassign" : "teach.drop",
      cls: existing,
      target: teacher ? { _id: existing.teacherId, name: teacher.name } : null,
      before: { teacher: teacher?.name ?? null },
      after: { teacher: null },
      reason,
    });
  }
  return jsonOk({ _id: id, teacher: null });
});
