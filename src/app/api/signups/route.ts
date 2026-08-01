import { ApiError, handle, jsonOk, objectId, parseBody, requireUser } from "@/lib/api";
import { ClassSession } from "@/lib/models/ClassSession";
import { Signup } from "@/lib/models/Signup";
import { User } from "@/lib/models/User";
import { bookClass } from "@/lib/bookings";
import { signupCreateSchema } from "@/lib/validation";

/** GET /api/signups — the signed-in member's reservations. */
export const GET = handle(async (request: Request) => {
  const viewer = await requireUser();
  const includePast = new URL(request.url).searchParams.get("includePast") === "true";

  const signups = await Signup.find({
    userId: objectId(viewer.id, "userId"),
    status: { $in: ["booked", "waitlisted"] },
  })
    .sort({ createdAt: -1 })
    .limit(300)
    .lean();

  const sessions = await ClassSession.find({ _id: { $in: signups.map((signup) => signup.classId) } }).lean();
  const sessionMap = new Map(sessions.map((session) => [String(session._id), session]));
  const now = new Date();

  const rows = signups
    .map((signup) => {
      const session = sessionMap.get(String(signup.classId));
      if (!session) return null;
      return {
        signupId: String(signup._id),
        status: signup.status as "booked" | "waitlisted",
        classId: String(session._id),
        name: session.name,
        date: session.date,
        startTime: session.startTime,
        endTime: session.endTime,
        startsAt: session.startsAt.toISOString(),
        location: session.location ?? "",
        instructor: session.instructor ?? "",
        cancelled: session.cancelled,
        past: session.endsAt.getTime() < now.getTime(),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .filter((row) => includePast || !row.past)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return jsonOk({ signups: rows });
});

/**
 * POST /api/signups — reserve a spot.
 * Members book themselves; admins may pass `userId` to book someone else and
 * `overrideCapacity` to seat them past the cap.
 */
export const POST = handle(async (request: Request) => {
  const actor = await requireUser();
  const body = await parseBody(request, signupCreateSchema);

  const targetUserId = body.userId ?? actor.id;
  if (targetUserId !== actor.id && actor.role !== "admin") {
    throw new ApiError(403, "Only an admin can book someone else in.");
  }
  if (body.overrideCapacity && actor.role !== "admin") {
    throw new ApiError(403, "Only an admin can override capacity.");
  }

  const userId = objectId(targetUserId, "userId");
  const target = await User.findById(userId).select("active name").lean();
  if (!target) throw new ApiError(404, "User not found.");
  if (!target.active) throw new ApiError(409, "That account is deactivated.");

  const outcome = await bookClass({
    classId: objectId(body.classId, "classId"),
    userId,
    actorId: objectId(actor.id, "actor"),
    overrideCapacity: Boolean(body.overrideCapacity),
  });

  return jsonOk(outcome, 201);
});
