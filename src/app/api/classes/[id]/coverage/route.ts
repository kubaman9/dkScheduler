import { ApiError, handle, isAdminUser, jsonOk, objectId, parseBody, requireStaff } from "@/lib/api";
import { audit } from "@/lib/audit";
import { assertNoClash } from "@/lib/conflicts";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { findTeacher, leadRemoval } from "@/lib/teaching";
import { coverageSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/classes/:id/coverage — the cover flow for a paid shift.
 *
 * - request: the assigned instructor asks for cover (or reports a late or
 *   emergency absence with `urgent`). They stay assigned and responsible.
 * - withdraw: they take the request back.
 * - accept: another instructor takes the shift. Only then does it move.
 * - approve-drop: an admin lets the instructor off; the class goes back to open.
 */
export const POST = handle(async (request: Request, context: Context) => {
  const viewer = await requireStaff();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const body = await parseBody(request, coverageSchema);
  const admin = isAdminUser(viewer);

  const cls = await ClassSession.findById(classId)
    .select("name date startTime startsAt endsAt cancelled teacherId coTeacherIds instructor coverageRequest")
    .lean();
  if (!cls) throw new ApiError(404, "Class not found.");
  if (cls.cancelled) throw new ApiError(409, "That class is cancelled.");
  if (!cls.teacherId) throw new ApiError(409, "Nobody is teaching that class, so it doesn't need cover. Pick it up instead.");
  const teacherName = (await User.findById(cls.teacherId).select("name").lean())?.name ?? cls.instructor ?? "";
  const teacherRef = { _id: cls.teacherId, name: teacherName };
  const isTeacher = String(cls.teacherId) === viewer.id;

  if (body.action === "request") {
    if (!isTeacher && !admin) throw new ApiError(403, "Only the instructor teaching it can ask for cover.");
    if (cls.endsAt < new Date() && !body.urgent) throw new ApiError(409, "That class is already over.");
    const updated = await ClassSession.updateOne(
      { _id: classId, teacherId: cls.teacherId },
      {
        $set: {
          coverageRequest: {
            requestedBy: cls.teacherId,
            requestedAt: new Date(),
            reason: body.reason,
            urgent: body.urgent,
          },
        },
      },
    );
    if (!updated.matchedCount) throw new ApiError(409, "Who's teaching that class just changed. Refresh and try again.");
    await audit({
      actor: viewer,
      action: "coverage.request",
      cls,
      target: teacherRef,
      before: { status: cls.coverageRequest ? "Coverage requested" : "Confirmed" },
      after: { status: body.urgent ? "Absence reported" : "Coverage requested" },
      reason: body.reason,
    });
    return jsonOk({ _id: id, coverageRequested: true });
  }

  if (!cls.coverageRequest) throw new ApiError(409, "There's no open cover request on that class.");

  if (body.action === "withdraw") {
    if (!isTeacher && !admin) throw new ApiError(403, "Only the instructor who asked can take it back.");
    await ClassSession.updateOne({ _id: classId }, { $set: { coverageRequest: null } });
    await audit({ actor: viewer, action: "coverage.withdraw", cls, target: teacherRef, reason: body.reason });
    return jsonOk({ _id: id, coverageRequested: false });
  }

  if (body.action === "accept") {
    if (isTeacher) throw new ApiError(409, "You can't cover your own class.");
    if (cls.endsAt < new Date()) throw new ApiError(409, "That class is already over.");
    const me = await findTeacher(objectId(viewer.id));
    await assertNoClash(me._id, me.name, cls, true);
    // Atomic: only the first person to accept gets it, and only while the
    // original teacher is still on it.
    const moved = await ClassSession.findOneAndUpdate(
      { _id: classId, teacherId: cls.teacherId, coverageRequest: { $ne: null } },
      // An extra instructor who covers becomes the lead.
      { $set: { teacherId: me._id, instructor: me.name, coverageRequest: null }, $pull: { coTeacherIds: me._id } },
      { new: true },
    ).lean();
    if (!moved) throw new ApiError(409, "Someone else already took that class.");
    await audit({
      actor: viewer,
      action: "coverage.accept",
      cls,
      target: me,
      before: { teacher: teacherName, status: "Coverage requested" },
      after: { teacher: me.name, status: "Replacement accepted" },
    });
    return jsonOk({ _id: id, teacher: { id: String(me._id), name: me.name } });
  }

  // approve-drop
  if (!admin) throw new ApiError(403, "Only an admin can approve a drop.");
  // An extra instructor on the class takes over as lead, if there is one.
  const { update, next } = await leadRemoval(cls);
  await ClassSession.updateOne({ _id: classId, teacherId: cls.teacherId }, update);
  await audit({
    actor: viewer,
    action: "coverage.approve-drop",
    cls,
    target: teacherRef,
    before: { teacher: teacherName, status: "Coverage requested" },
    after: next ? { teacher: next.name, status: "Confirmed" } : { teacher: null, status: "Needs an instructor" },
    reason: body.reason,
  });
  return jsonOk({ _id: id, teacher: next ? { id: String(next._id), name: next.name } : null });
});
