import type { Types } from "mongoose";
import { ApiError } from "./api";
import { ClassSession } from "./models/ClassSession";
import { formatClockTime } from "./time";

/**
 * One person can't be in two places at once, whatever the role: teaching one
 * class and assisting another that overlaps counts as a clash. Compares the
 * start and end instants, so it holds across time zones and DST.
 */
export async function findClash(
  userId: Types.ObjectId,
  startsAt: Date,
  endsAt: Date,
  excludeClassId?: Types.ObjectId,
) {
  const filter: Record<string, unknown> = {
    cancelled: { $ne: true },
    startsAt: { $lt: endsAt },
    endsAt: { $gt: startsAt },
    $or: [{ teacherId: userId }, { coTeacherIds: userId }, { assistantIds: userId }],
  };
  if (excludeClassId) filter._id = { $ne: excludeClassId };
  return ClassSession.findOne(filter).select("name date startTime endTime teacherId coTeacherIds").lean();
}

/** Throws a 409 that names the other class when there's a clash. */
export async function assertNoClash(
  userId: Types.ObjectId,
  personName: string,
  cls: { _id: Types.ObjectId; startsAt: Date; endsAt: Date },
  isSelf: boolean,
): Promise<void> {
  const clash = await findClash(userId, cls.startsAt, cls.endsAt, cls._id);
  if (!clash) return;
  const teaching =
    (clash.teacherId && clash.teacherId.equals(userId)) ||
    (clash.coTeacherIds ?? []).some((id) => id.equals(userId));
  const role = teaching ? "teaching" : "assisting";
  const who = isSelf ? "You're" : `${personName} is`;
  throw new ApiError(
    409,
    `${who} already ${role} ${clash.name} at ${formatClockTime(clash.startTime)}, which overlaps this class.`,
  );
}
