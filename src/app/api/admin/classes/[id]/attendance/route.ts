import { ApiError, handle, jsonOk, objectId, parseBody, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { ClassSession } from "@/lib/models/ClassSession";
import { attendanceSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

/**
 * PUT /api/admin/classes/:id/attendance — record what actually happened.
 * Payroll counts confirmed hours, and Masters Club credit needs "attended".
 * Corrections overwrite the record but the audit log keeps the old version.
 */
export const PUT = handle(async (request: Request, context: Context) => {
  const viewer = await requireAdmin();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const body = await parseBody(request, attendanceSchema);

  const cls = await ClassSession.findById(classId)
    .select("name date startTime startsAt endsAt teacherId coTeacherIds assistantIds attendance")
    .lean();
  if (!cls) throw new ApiError(404, "Class not found.");
  if (cls.startsAt > new Date()) throw new ApiError(409, "You can record attendance once the class has started.");
  if (body.teacher && !cls.teacherId) throw new ApiError(400, "Nobody was assigned to teach that class.");

  const coSet = new Set((cls.coTeacherIds ?? []).map(String));
  for (const t of body.coTeachers) {
    if (!coSet.has(t.userId)) throw new ApiError(400, "Someone in that list wasn't teaching the class.");
  }

  const assistantSet = new Set((cls.assistantIds ?? []).map(String));
  for (const a of body.assistants) {
    if (!assistantSet.has(a.userId)) throw new ApiError(400, "Someone in that list wasn't assisting the class.");
  }

  const attendance = {
    checkedAt: new Date(),
    checkedBy: objectId(viewer.id),
    teacher: cls.teacherId ? body.teacher : null,
    actualMinutes:
      body.teacher === "attended" || body.coTeachers.some((t) => t.status === "attended") ? body.actualMinutes : null,
    coTeachers: body.coTeachers.map((t) => ({ userId: objectId(t.userId), status: t.status })),
    assistants: body.assistants.map((a) => ({ userId: objectId(a.userId), status: a.status })),
    note: body.note,
  };
  await ClassSession.updateOne({ _id: classId }, { $set: { attendance } });
  await audit({
    actor: viewer,
    action: "attendance.record",
    cls,
    before: cls.attendance
      ? {
          teacher: cls.attendance.teacher,
          actualMinutes: cls.attendance.actualMinutes,
          coTeachers: cls.attendance.coTeachers?.length ?? 0,
          assistants: cls.attendance.assistants?.length ?? 0,
        }
      : null,
    after: {
      teacher: attendance.teacher,
      actualMinutes: attendance.actualMinutes,
      coTeachers: attendance.coTeachers.length,
      assistants: attendance.assistants.length,
    },
    reason: body.note,
  });
  return jsonOk({ _id: id, attendance: { teacher: attendance.teacher, actualMinutes: attendance.actualMinutes } });
});
