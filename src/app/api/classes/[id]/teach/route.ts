import { ApiError, handle, isAdminUser, jsonOk, objectId, parseBody, requireStaff } from "@/lib/api";
import { audit } from "@/lib/audit";
import { assertNoClash } from "@/lib/conflicts";
import { instructorIds } from "@/lib/instructors";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { getRules, insideWindow } from "@/lib/rules";
import { MAX_INSTRUCTORS, findTeacher, leadRemoval } from "@/lib/teaching";
import { teachSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

const CLASS_FIELDS = "name date startTime teacherId coTeacherIds cancelled startsAt endsAt coverageRequest";

/**
 * POST /api/classes/:id/teach — sign up to teach a class.
 * A class has a lead instructor and can have extra instructors alongside.
 * Instructors pick up a class nobody is teaching, or join one that already
 * has someone (`as: "extra"`). Admins can pass `teacherId` to assign any
 * active instructor as the lead or as an extra. Every instructor on a class
 * gets its hours. Nobody can be booked into two overlapping classes.
 */
export const POST = handle(async (request: Request, context: Context) => {
  const viewer = await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  // An empty body means "me, as the lead".
  const hasBody = (request.headers.get("content-length") ?? "0") !== "0" || request.headers.has("content-type");
  const body = hasBody ? await parseBody(request, teachSchema) : {};
  const admin = isAdminUser(viewer);

  const wantsOther = Boolean(body.teacherId && body.teacherId !== viewer.id);
  if (wantsOther && !admin) {
    throw new ApiError(403, "Only admins can assign other instructors.");
  }
  const teacherId = objectId(body.teacherId ?? viewer.id, "teacherId");
  const teacher = await findTeacher(teacherId);
  const teacherRef = { id: String(teacher._id), name: teacher.name };

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (existing.cancelled) throw new ApiError(409, "That class is cancelled.");
  if (!admin && existing.endsAt < new Date()) throw new ApiError(409, "That class is already over.");

  const onClass = instructorIds(existing);
  // Joining a class with nobody on it makes you the lead.
  const asExtra = body.as === "extra" && Boolean(existing.teacherId);

  if (asExtra) {
    if (onClass.includes(String(teacherId))) {
      return jsonOk({ _id: id, teacher: teacherRef, extra: true });
    }
    if (onClass.length >= MAX_INSTRUCTORS) {
      throw new ApiError(409, `That class already has ${MAX_INSTRUCTORS} instructors.`);
    }
    await assertNoClash(teacherId, teacher.name, existing, !wantsOther);
    // Atomic: only add while there's room and they aren't the lead.
    const updated = await ClassSession.findOneAndUpdate(
      {
        _id: classId,
        cancelled: { $ne: true },
        teacherId: { $ne: teacherId },
        [`coTeacherIds.${MAX_INSTRUCTORS - 2}`]: { $exists: false },
      },
      { $addToSet: { coTeacherIds: teacherId } },
      { new: true },
    ).lean();
    if (!updated) throw new ApiError(409, "That class changed while you were looking. Try again.");
    await audit({
      actor: viewer,
      action: wantsOther ? "teach.add-extra" : "teach.join",
      cls: existing,
      target: teacher,
      before: { instructors: onClass.length },
      after: { instructors: instructorIds(updated).length },
    });
    return jsonOk({ _id: id, teacher: teacherRef, extra: true });
  }

  if (existing.teacherId && existing.teacherId.equals(teacherId)) {
    return jsonOk({ _id: id, teacher: teacherRef });
  }

  const filter: Record<string, unknown> = { _id: classId, cancelled: { $ne: true } };
  if (!admin) {
    // Instructors only claim open classes as the lead, and the claim is atomic.
    if (existing.teacherId) {
      throw new ApiError(
        409,
        existing.coverageRequest
          ? "Someone is teaching that class. Use Cover this to take it over."
          : "Someone is already leading that class. Use Teach too to join them.",
      );
    }
    filter.teacherId = null;
  }
  await assertNoClash(teacherId, teacher.name, existing, !wantsOther);

  // Assigning a lead settles any open cover request. If they were an extra
  // instructor on this class, they move up to lead.
  const updated = await ClassSession.findOneAndUpdate(
    filter,
    {
      $set: { teacherId, instructor: teacher.name, coverageRequest: null },
      $pull: { coTeacherIds: teacherId },
    },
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

  return jsonOk({ _id: String(updated._id), teacher: teacherRef });
});

/**
 * DELETE /api/classes/:id/teach[?userId=…] — stop teaching.
 * An extra instructor can step off any time before the class starts, since
 * the lead still covers it. The lead can drop until the no-drop window
 * (48 hours by default); inside it they ask for cover instead. When the lead
 * leaves and an extra instructor is on the class, the extra becomes the lead.
 * Admins can take anyone off, any time; `userId` picks who.
 */
export const DELETE = handle(async (request: Request, context: Context) => {
  const viewer = await requireStaff();
  await dbConnect();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const params = new URL(request.url).searchParams;
  const reason = (params.get("reason") ?? "").slice(0, 500);
  const admin = isAdminUser(viewer);

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");

  const requested = params.get("userId");
  if (requested && requested !== viewer.id && !admin) {
    throw new ApiError(403, "Only admins can take other instructors off a class.");
  }
  // Without a userId, an admin who isn't on the class means the lead;
  // anyone else means themselves.
  const viewerOnClass = instructorIds(existing).includes(viewer.id);
  const whoId =
    requested ?? (admin && !viewerOnClass && existing.teacherId ? String(existing.teacherId) : viewer.id);
  const isLead = Boolean(existing.teacherId && String(existing.teacherId) === whoId);
  const isExtra = !isLead && (existing.coTeacherIds ?? []).some((t) => String(t) === whoId);
  const self = whoId === viewer.id;

  if (!isLead && !isExtra) {
    if (!admin) throw new ApiError(403, "You aren't teaching that class.");
    return jsonOk({ _id: id, teacher: null });
  }
  if (!admin && existing.startsAt < new Date()) throw new ApiError(409, "That class has already started.");

  const who = await User.findById(whoId).select("name").lean();
  const whoRef = who ? { _id: objectId(whoId), name: who.name } : null;

  if (isExtra) {
    const result = await ClassSession.updateOne({ _id: classId }, { $pull: { coTeacherIds: objectId(whoId) } });
    if (result.modifiedCount) {
      await audit({
        actor: viewer,
        action: self ? "teach.leave" : "teach.remove-extra",
        cls: existing,
        target: whoRef,
        before: { instructors: instructorIds(existing).length },
        after: { instructors: instructorIds(existing).length - 1 },
        reason,
      });
    }
    return jsonOk({ _id: id, removed: whoId });
  }

  if (!admin) {
    const rules = await getRules();
    if (insideWindow(existing.startsAt, rules.instructorDropHours)) {
      throw new ApiError(
        409,
        `This class starts within ${rules.instructorDropHours} hours, so you can't drop it. Ask for cover instead, and you stay on it until someone takes it or an admin approves.`,
        { code: "inside-window", windowHours: rules.instructorDropHours },
      );
    }
  }

  const { update, next } = await leadRemoval(existing);
  const result = await ClassSession.updateOne({ _id: classId, teacherId: existing.teacherId }, update);
  if (result.modifiedCount) {
    await audit({
      actor: viewer,
      action: admin && !self ? "teach.unassign" : "teach.drop",
      cls: existing,
      target: whoRef,
      before: { teacher: who?.name ?? null },
      after: { teacher: next?.name ?? null },
      reason,
    });
  }
  return jsonOk({ _id: id, teacher: next ? { id: String(next._id), name: next.name } : null });
});
