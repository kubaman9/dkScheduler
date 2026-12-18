/**
 * A class has a lead instructor (`teacherId`) and may have extra instructors
 * (`coTeacherIds`). Every instructor on a class gets its hours.
 */
type Ref = { toString(): string } | string | null | undefined;

export type HasInstructors = {
  teacherId?: Ref;
  coTeacherIds?: Ref[] | null;
};

export type InstructorAttendance = {
  teacher?: string | null;
  actualMinutes?: number | null;
  coTeachers?: Array<{ userId: Ref; status: string }> | null;
} | null;

/** Everyone teaching the class, lead first, without repeats. */
export function instructorIds(cls: HasInstructors): string[] {
  const ids: string[] = [];
  if (cls.teacherId) ids.push(String(cls.teacherId));
  for (const id of cls.coTeacherIds ?? []) {
    const key = String(id);
    if (id && !ids.includes(key)) ids.push(key);
  }
  return ids;
}

export function coTeacherIdsOf(cls: HasInstructors): string[] {
  return instructorIds(cls).filter((id) => id !== (cls.teacherId ? String(cls.teacherId) : ""));
}

export function isInstructor(cls: HasInstructors, userId: string): boolean {
  return instructorIds(cls).includes(userId);
}

/** Mongo filter: classes where this person is the lead or an extra instructor. */
export function teachingFilter(userId: unknown): Record<string, unknown> {
  return { $or: [{ teacherId: userId }, { coTeacherIds: userId }] };
}

/**
 * The attendance check for one instructor, in the shape the timesheet
 * expects. The lead uses `attendance.teacher`; an extra instructor uses their
 * entry in `attendance.coTeachers`. Minutes taught are shared by the class.
 */
export function attendanceFor(
  cls: HasInstructors & { attendance?: InstructorAttendance },
  userId: string,
): { teacher: string | null; actualMinutes: number | null } | null {
  const att = cls.attendance;
  if (!att) return null;
  const actualMinutes = att.actualMinutes ?? null;
  if (cls.teacherId && String(cls.teacherId) === userId) {
    return { teacher: att.teacher ?? null, actualMinutes };
  }
  const entry = (att.coTeachers ?? []).find((c) => String(c.userId) === userId);
  return { teacher: entry?.status ?? null, actualMinutes };
}
