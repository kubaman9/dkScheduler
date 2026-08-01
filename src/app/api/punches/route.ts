import { ApiError, handle, jsonOk, objectId, parseBody, parseQuery, requireStaff, requireUser } from "@/lib/api";
import { Punch } from "@/lib/models/Punch";
import { User } from "@/lib/models/User";
import { punchCreateSchema, punchSchema, timesheetQuerySchema } from "@/lib/validation";
import { env } from "@/lib/env";
import { payPeriodFor } from "@/lib/timesheets";
import { localDateTimeToUtc, addDaysToDateString } from "@/lib/time";
import { latestPunch } from "@/lib/punches";

/**
 * GET /api/punches — punch history.
 * Staff see their own; admins may pass `?userId=` (or omit for everyone).
 * Window comes from `?from`/`?to` or the pay period at `?offset`.
 */
export const GET = handle(async (request: Request) => {
  const user = await requireStaff();
  const query = parseQuery(request, timesheetQuerySchema);

  const filter: Record<string, unknown> = { deletedAt: null };

  if (user.role === "admin") {
    if (query.userId && query.userId !== "all") filter.userId = objectId(query.userId, "userId");
  } else {
    if (query.userId && query.userId !== user.id) {
      throw new ApiError(403, "You can only view your own punches.");
    }
    filter.userId = objectId(user.id, "userId");
  }

  const timeZone = env.gymTimezone;
  let start: Date;
  let endExclusive: Date;
  let label: string;

  if (query.from && query.to) {
    start = localDateTimeToUtc(query.from, "00:00", timeZone);
    endExclusive = localDateTimeToUtc(addDaysToDateString(query.to, 1), "00:00", timeZone);
    label = `${query.from} → ${query.to}`;
  } else {
    const period = payPeriodFor(
      new Date(),
      { type: env.payPeriodType, anchor: env.payPeriodAnchor, timeZone },
      query.offset,
    );
    start = period.start;
    endExclusive = period.endExclusive;
    label = period.label;
  }

  filter.timestamp = { $gte: start, $lt: endExclusive };

  const punches = await Punch.find(filter).sort({ timestamp: 1 }).limit(2000).lean();
  const userIds = [...new Set(punches.map((punch) => String(punch.userId)))];
  const users = await User.find({ _id: { $in: userIds } })
    .select("name email role")
    .lean();
  const userMap = new Map(users.map((entry) => [String(entry._id), entry]));

  return jsonOk({
    period: { start: start.toISOString(), endExclusive: endExclusive.toISOString(), label },
    timezone: timeZone,
    punches: punches.map((punch) => ({
      _id: String(punch._id),
      userId: String(punch.userId),
      userName: userMap.get(String(punch.userId))?.name ?? "Unknown",
      userEmail: userMap.get(String(punch.userId))?.email ?? "",
      type: punch.type,
      timestamp: punch.timestamp,
      location: punch.location ?? "",
      note: punch.note ?? "",
      edited: Boolean(punch.editedAt),
      originalTimestamp: punch.originalTimestamp,
      edits: punch.edits ?? [],
    })),
  });
});

/**
 * POST /api/punches — clock in or out.
 * Admins may pass a full body (`userId` + `timestamp`) to add a punch for
 * someone else; that path records an audit entry.
 */
export const POST = handle(async (request: Request) => {
  const actor = await requireUser();
  const raw = await request.clone().json().catch(() => ({}));
  const isAdminCreate =
    actor.role === "admin" && typeof raw === "object" && raw !== null && "userId" in (raw as object);

  if (isAdminCreate) {
    const body = await parseBody(request, punchCreateSchema);
    const targetId = objectId(body.userId, "userId");
    const target = await User.findById(targetId).select("name role active").lean();
    if (!target) throw new ApiError(404, "User not found.");

    const punch = await Punch.create({
      userId: targetId,
      type: body.type,
      timestamp: new Date(body.timestamp),
      location: body.location ?? "",
      note: body.note ?? "",
      source: "admin",
      editedBy: objectId(actor.id, "actor"),
      editedAt: new Date(),
      edits: [
        {
          field: "created",
          from: "",
          to: new Date(body.timestamp).toISOString(),
          reason: body.reason ?? "",
          editedBy: objectId(actor.id, "actor"),
          editedByName: actor.name ?? "",
        },
      ],
    });

    return jsonOk({ _id: String(punch._id), type: punch.type, timestamp: punch.timestamp }, 201);
  }

  if (actor.role === "member") {
    throw new ApiError(403, "Only staff can clock in and out.");
  }

  const body = await parseBody(request, punchSchema);
  const userId = objectId(actor.id, "userId");
  const last = await latestPunch(userId);

  if (body.type === "in" && last?.type === "in") {
    throw new ApiError(409, "You already have an open shift. Clock out first.");
  }
  if (body.type === "out" && last?.type !== "in") {
    throw new ApiError(409, "You are not clocked in.");
  }

  const punch = await Punch.create({
    userId,
    type: body.type,
    timestamp: new Date(),
    location: body.location ?? "",
    note: body.note ?? "",
    coordinates: body.coordinates
      ? { lat: body.coordinates.lat, lng: body.coordinates.lng, accuracy: body.coordinates.accuracy ?? null }
      : undefined,
    source: "web",
  });

  return jsonOk(
    {
      _id: String(punch._id),
      type: punch.type,
      timestamp: punch.timestamp,
      openShift: punch.type === "in",
    },
    201,
  );
});
