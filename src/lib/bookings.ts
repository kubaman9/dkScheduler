import { Types } from "mongoose";
import { ApiError } from "./api";
import { ClassSession, type ClassSessionDoc } from "./models/ClassSession";
import { Signup } from "./models/Signup";

export type BookingOutcome = {
  status: "booked" | "waitlisted";
  signupId: string;
  position?: number;
};

/** Live counts for a class. */
export async function getClassCounts(classId: Types.ObjectId): Promise<{
  booked: number;
  waitlisted: number;
}> {
  const rows = await Signup.aggregate<{ _id: string; count: number }>([
    { $match: { classId, status: { $in: ["booked", "waitlisted"] } } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const counts = { booked: 0, waitlisted: 0 };
  for (const row of rows) {
    if (row._id === "booked") counts.booked = row.count;
    if (row._id === "waitlisted") counts.waitlisted = row.count;
  }
  return counts;
}

/**
 * Reserve a spot.
 *
 * Capacity is enforced optimistically: we check, insert, then re-check the
 * new signup's rank. Two members booking the last spot at the same instant
 * both pass the first check, but only the earlier `createdAt` keeps the spot —
 * the other is flipped to the waitlist instead of silently over-filling the
 * class. `overrideCapacity` (admin only) skips the whole dance.
 */
export async function bookClass(params: {
  classId: Types.ObjectId;
  userId: Types.ObjectId;
  actorId: Types.ObjectId;
  overrideCapacity?: boolean;
  now?: Date;
}): Promise<BookingOutcome> {
  const { classId, userId, actorId, overrideCapacity = false } = params;
  const now = params.now ?? new Date();

  const session = await ClassSession.findById(classId);
  if (!session) throw new ApiError(404, "Class not found.");
  if (session.cancelled) throw new ApiError(409, "That class has been cancelled.");
  if (!overrideCapacity && session.startsAt.getTime() <= now.getTime()) {
    throw new ApiError(409, "That class has already started.");
  }

  const existing = await Signup.findOne({
    classId,
    userId,
    status: { $in: ["booked", "waitlisted"] },
  });
  if (existing) {
    throw new ApiError(409, existing.status === "booked" ? "Already booked." : "Already on the waitlist.");
  }

  const counts = await getClassCounts(classId);
  const hasRoom = overrideCapacity || counts.booked < session.maxCapacity;

  if (!hasRoom && !session.waitlistEnabled) {
    throw new ApiError(409, "That class is full.");
  }

  let signup;
  try {
    signup = await Signup.create({
      classId,
      userId,
      status: hasRoom ? "booked" : "waitlisted",
      overrideCapacity,
      bookedBy: actorId,
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: number }).code === 11000) {
      throw new ApiError(409, "You already have a reservation for that class.");
    }
    throw error;
  }

  if (signup.status === "booked" && !overrideCapacity) {
    // Re-check under contention.
    const rank = await Signup.countDocuments({
      classId,
      status: "booked",
      overrideCapacity: false,
      $or: [{ createdAt: { $lt: signup.createdAt } }, { createdAt: signup.createdAt, _id: { $lt: signup._id } }],
    });
    if (rank >= session.maxCapacity) {
      if (!session.waitlistEnabled) {
        await Signup.deleteOne({ _id: signup._id });
        throw new ApiError(409, "That class just filled up.");
      }
      signup.status = "waitlisted";
      await signup.save();
    }
  }

  const outcome: BookingOutcome = { status: signup.status as "booked" | "waitlisted", signupId: String(signup._id) };
  if (outcome.status === "waitlisted") {
    outcome.position = await waitlistPosition(classId, signup._id);
  }
  return outcome;
}

export async function waitlistPosition(classId: Types.ObjectId, signupId: Types.ObjectId): Promise<number> {
  const signup = await Signup.findById(signupId);
  if (!signup || signup.status !== "waitlisted") return 0;
  const ahead = await Signup.countDocuments({
    classId,
    status: "waitlisted",
    createdAt: { $lt: signup.createdAt },
  });
  return ahead + 1;
}

/**
 * Promote the longest-waiting member into a freed spot. Runs in a loop so a
 * capacity increase (admin raising maxCapacity) fills several spots at once.
 */
export async function promoteWaitlist(session: ClassSessionDoc): Promise<number> {
  let promoted = 0;

  for (;;) {
    const counts = await getClassCounts(session._id);
    if (counts.booked >= session.maxCapacity || counts.waitlisted === 0) break;

    const next = await Signup.findOneAndUpdate(
      { classId: session._id, status: "waitlisted" },
      { $set: { status: "booked", promotedAt: new Date() } },
      { sort: { createdAt: 1 }, returnDocument: "after" },
    );
    if (!next) break;
    promoted += 1;
  }

  return promoted;
}

/** Cancel a signup and backfill from the waitlist. */
export async function cancelSignup(params: {
  signupId: Types.ObjectId;
  actorId: Types.ObjectId;
  isAdmin: boolean;
  requesterId: Types.ObjectId;
}): Promise<{ promoted: number }> {
  const signup = await Signup.findById(params.signupId);
  if (!signup) throw new ApiError(404, "Reservation not found.");
  if (!params.isAdmin && !signup.userId.equals(params.requesterId)) {
    throw new ApiError(403, "You can only cancel your own reservation.");
  }
  if (signup.status === "cancelled") return { promoted: 0 };

  signup.status = "cancelled";
  signup.cancelledAt = new Date();
  signup.cancelledBy = params.actorId;
  await signup.save();

  const session = await ClassSession.findById(signup.classId);
  if (!session) return { promoted: 0 };

  return { promoted: await promoteWaitlist(session) };
}
