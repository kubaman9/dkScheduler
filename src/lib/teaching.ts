import { Types } from "mongoose";
import { ApiError } from "./api";
import { attendanceFor, instructorIds } from "./instructors";
import { env } from "./env";
import { ClassSession } from "./models/ClassSession";
import { User } from "./models/User";
import { withRole } from "./roles";
import { payPeriodFor, summarizeTeaching, type TeachingLine } from "./timesheets";
import { addDaysToDateString, localDateTimeToUtc } from "./time";

export type ResolvedPeriod = {
  start: Date;
  endExclusive: Date;
  label: string;
  fileLabel: string;
};

/** Turns a timesheet query (an offset or a from/to pair) into a period. */
export function resolvePeriod(query: { offset?: number; from?: string; to?: string }): ResolvedPeriod {
  const timeZone = env.gymTimezone;
  if (query.from && query.to) {
    if (query.to < query.from) throw new ApiError(400, "`to` must not be before `from`.");
    return {
      start: localDateTimeToUtc(query.from, "00:00", timeZone),
      endExclusive: localDateTimeToUtc(addDaysToDateString(query.to, 1), "00:00", timeZone),
      label: `${query.from} → ${query.to}`,
      fileLabel: `${query.from}_${query.to}`,
    };
  }
  const period = payPeriodFor(
    new Date(),
    { type: env.payPeriodType, anchor: env.payPeriodAnchor, timeZone },
    query.offset ?? 0,
  );
  return {
    start: period.start,
    endExclusive: period.endExclusive,
    label: period.label,
    fileLabel: `${period.startDate}_${period.endDate}`,
  };
}

export type TeachingRow = {
  userId: string;
  userName: string;
  userEmail: string;
  taughtHours: number;
  confirmedHours: number;
  awaitingCheckHours: number;
  scheduledHours: number;
  lines: TeachingLine[];
};

/**
 * Hours for a period come from the classes each person is signed up to teach:
 * classes that have ended count as taught, the rest as scheduled.
 */
export async function loadTeachingRows(
  period: ResolvedPeriod,
  teacherIds: Types.ObjectId[] | "all",
  now: Date = new Date(),
): Promise<TeachingRow[]> {
  const filter: Record<string, unknown> = {
    startsAt: { $gte: period.start, $lt: period.endExclusive },
    cancelled: { $ne: true },
  };
  if (teacherIds === "all") {
    filter.$or = [{ teacherId: { $ne: null } }, { "coTeacherIds.0": { $exists: true } }];
  } else {
    filter.$or = [{ teacherId: { $in: teacherIds } }, { coTeacherIds: { $in: teacherIds } }];
  }
  const wanted = teacherIds === "all" ? null : new Set(teacherIds.map(String));
  const classes = await ClassSession.find(filter)
    .select("name date startTime endTime startsAt endsAt cancelled teacherId coTeacherIds attendance")
    .sort({ startsAt: 1 })
    .limit(5000)
    .lean();

  const byUser = new Map<string, typeof classes>();
  // Every instructor on a class gets its hours, the lead and any extras.
  for (const cls of classes) {
    for (const key of instructorIds(cls)) {
      if (wanted && !wanted.has(key)) continue;
      if (!byUser.has(key)) byUser.set(key, []);
      byUser.get(key)!.push(cls);
    }
  }

  const users = await User.find({ _id: { $in: [...byUser.keys()] } }).select("name email").lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  const rows: TeachingRow[] = [...byUser.entries()].map(([userId, list]) => {
    const summary = summarizeTeaching(
      list.map((c) => ({
        _id: String(c._id),
        name: c.name,
        date: c.date,
        startTime: c.startTime,
        endTime: c.endTime,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        cancelled: c.cancelled,
        attendance: attendanceFor(c, userId),
      })),
      now,
    );
    return {
      userId,
      userName: userMap.get(userId)?.name ?? "Removed account",
      userEmail: userMap.get(userId)?.email ?? "",
      taughtHours: summary.taughtHours,
      confirmedHours: summary.confirmedHours,
      awaitingCheckHours: summary.awaitingCheckHours,
      scheduledHours: summary.scheduledHours,
      lines: summary.lines,
    };
  });
  rows.sort((a, b) => a.userName.localeCompare(b.userName));
  return rows;
}

/** Looks up a user who may teach (staff or admin), or throws. */
export async function findTeacher(id: Types.ObjectId) {
  const user = await User.findOne({ _id: id, active: true, ...withRole("staff", "admin") })
    .select("name email role")
    .lean();
  if (!user) throw new ApiError(400, "That person isn't an active instructor.");
  return user;
}

/** Most instructors one class can have, the lead included. */
export const MAX_INSTRUCTORS = 6;

/**
 * The update that takes the lead instructor off a class. When extra
 * instructors are on it, the first one becomes the lead so the class stays
 * covered; otherwise the class goes back to needing an instructor.
 */
export async function leadRemoval(cls: { teacherId?: Types.ObjectId | null; coTeacherIds?: Types.ObjectId[] | null }) {
  const next = (cls.coTeacherIds ?? []).find((id) => !cls.teacherId || !id.equals(cls.teacherId)) ?? null;
  if (!next) {
    return {
      update: { $set: { teacherId: null, instructor: "", coverageRequest: null } },
      next: null as { _id: Types.ObjectId; name: string } | null,
    };
  }
  const user = await User.findById(next).select("name").lean();
  const name = user?.name ?? "";
  return {
    update: { $set: { teacherId: next, instructor: name, coverageRequest: null }, $pull: { coTeacherIds: next } },
    next: { _id: next, name },
  };
}
