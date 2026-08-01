import { ApiError, handle, jsonOk, objectId, parseBody, requireAdmin } from "@/lib/api";
import { currentUser } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { Signup } from "@/lib/models/Signup";
import { classUpdateSchema } from "@/lib/validation";
import { getClassCounts, promoteWaitlist } from "@/lib/bookings";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/classes/:id — one class with live counts. */
export const GET = handle(async (_request: Request, context: RouteContext) => {
  await dbConnect();
  const { id } = await context.params;
  const session = await ClassSession.findById(objectId(id, "class id")).lean();
  if (!session) throw new ApiError(404, "Class not found.");

  const counts = await getClassCounts(session._id);
  const viewer = await currentUser();
  const mySignup = viewer
    ? await Signup.findOne({
        classId: session._id,
        userId: objectId(viewer.id, "userId"),
        status: { $in: ["booked", "waitlisted"] },
      })
        .select("status")
        .lean()
    : null;

  return jsonOk({
    ...session,
    _id: String(session._id),
    booked: counts.booked,
    waitlisted: counts.waitlisted,
    spotsLeft: Math.max(0, session.maxCapacity - counts.booked),
    mySignup: mySignup ? { _id: String(mySignup._id), status: mySignup.status } : null,
  });
});

/**
 * PATCH /api/classes/:id — admin edits.
 *
 * Any admin-set capacity or detail sticks: the flags stop the next ZenPlanner
 * sync from overwriting it. Raising capacity immediately promotes waitlisted
 * members into the new spots. `applyToSeries` repeats the capacity change
 * across future occurrences with the same name and start time.
 */
export const PATCH = handle(async (request: Request, context: RouteContext) => {
  await requireAdmin();
  const { id } = await context.params;
  const body = await parseBody(request, classUpdateSchema);

  const session = await ClassSession.findById(objectId(id, "class id"));
  if (!session) throw new ApiError(404, "Class not found.");

  if (body.name !== undefined) {
    session.name = body.name;
    session.detailsOverridden = true;
  }
  if (body.description !== undefined) {
    session.description = body.description;
    session.detailsOverridden = true;
  }
  if (body.instructor !== undefined) {
    session.instructor = body.instructor;
    session.detailsOverridden = true;
  }
  if (body.location !== undefined) {
    session.location = body.location;
    session.detailsOverridden = true;
  }
  if (body.waitlistEnabled !== undefined) session.waitlistEnabled = body.waitlistEnabled;
  if (body.cancelled !== undefined) session.cancelled = body.cancelled;
  if (body.maxCapacity !== undefined) {
    session.maxCapacity = body.maxCapacity;
    session.capacityOverridden = true;
  }

  await session.save();

  let promoted = 0;
  if (body.maxCapacity !== undefined && !session.cancelled) {
    promoted = await promoteWaitlist(session);
  }

  let seriesUpdated = 0;
  if (body.applyToSeries && body.maxCapacity !== undefined) {
    const result = await ClassSession.updateMany(
      {
        _id: { $ne: session._id },
        name: session.name,
        startTime: session.startTime,
        dayOfWeek: session.dayOfWeek,
        startsAt: { $gte: new Date() },
      },
      { $set: { maxCapacity: body.maxCapacity, capacityOverridden: true } },
    );
    seriesUpdated = result.modifiedCount ?? 0;
  }

  const counts = await getClassCounts(session._id);
  return jsonOk({
    _id: String(session._id),
    maxCapacity: session.maxCapacity,
    cancelled: session.cancelled,
    waitlistEnabled: session.waitlistEnabled,
    booked: counts.booked,
    waitlisted: counts.waitlisted,
    promotedFromWaitlist: promoted,
    seriesUpdated,
  });
});

/**
 * DELETE /api/classes/:id — remove a manually created class.
 * Synced classes are cancelled instead so the next sync doesn't resurrect them.
 */
export const DELETE = handle(async (_request: Request, context: RouteContext) => {
  await requireAdmin();
  const { id } = await context.params;
  const session = await ClassSession.findById(objectId(id, "class id"));
  if (!session) throw new ApiError(404, "Class not found.");

  if (session.source === "manual") {
    await Signup.updateMany(
      { classId: session._id, status: { $in: ["booked", "waitlisted"] } },
      { $set: { status: "cancelled", cancelledAt: new Date() } },
    );
    await session.deleteOne();
    return jsonOk({ deleted: true });
  }

  session.cancelled = true;
  await session.save();
  return jsonOk({ deleted: false, cancelled: true });
});
