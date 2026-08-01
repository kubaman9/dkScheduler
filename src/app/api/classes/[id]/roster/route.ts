import { ApiError, handle, jsonOk, objectId, requireAdmin } from "@/lib/api";
import { ClassSession } from "@/lib/models/ClassSession";
import { Signup } from "@/lib/models/Signup";
import { User } from "@/lib/models/User";
import { getClassCounts } from "@/lib/bookings";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/classes/:id/roster — who is booked / waitlisted (admin only). */
export const GET = handle(async (_request: Request, context: RouteContext) => {
  await requireAdmin();
  const { id } = await context.params;
  const classId = objectId(id, "class id");

  const session = await ClassSession.findById(classId).lean();
  if (!session) throw new ApiError(404, "Class not found.");

  const signups = await Signup.find({ classId, status: { $in: ["booked", "waitlisted"] } })
    .sort({ status: 1, createdAt: 1 })
    .lean();

  const users = await User.find({ _id: { $in: signups.map((signup) => signup.userId) } })
    .select("name email phone role")
    .lean();
  const userMap = new Map(users.map((entry) => [String(entry._id), entry]));

  const counts = await getClassCounts(classId);
  let waitlistPosition = 0;

  return jsonOk({
    class: {
      _id: String(session._id),
      name: session.name,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      startsAt: session.startsAt,
      location: session.location ?? "",
      instructor: session.instructor ?? "",
      maxCapacity: session.maxCapacity,
      capacityOverridden: session.capacityOverridden,
      waitlistEnabled: session.waitlistEnabled,
      cancelled: session.cancelled,
      source: session.source,
      booked: counts.booked,
      waitlisted: counts.waitlisted,
      spotsLeft: Math.max(0, session.maxCapacity - counts.booked),
    },
    roster: signups.map((signup) => {
      const user = userMap.get(String(signup.userId));
      if (signup.status === "waitlisted") waitlistPosition += 1;
      return {
        signupId: String(signup._id),
        userId: String(signup.userId),
        name: user?.name ?? "Unknown",
        email: user?.email ?? "",
        phone: user?.phone ?? "",
        status: signup.status,
        position: signup.status === "waitlisted" ? waitlistPosition : null,
        overrideCapacity: signup.overrideCapacity,
        bookedAt: signup.createdAt,
      };
    }),
  });
});
