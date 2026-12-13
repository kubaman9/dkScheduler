import { Types } from "mongoose";
import { ApiError, handle, jsonOk, objectId, parseBody, parseQuery, requireAdmin } from "@/lib/api";
import { currentUser } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { Signup } from "@/lib/models/Signup";
import { classCreateSchema, classListQuerySchema } from "@/lib/validation";
import { env } from "@/lib/env";
import { findTeacher } from "@/lib/teaching";
import { addDaysToDateString, localDateTimeToUtc, localDayOfWeek, toLocalDateString } from "@/lib/time";

export type ClassListItem = {
  _id: string;
  name: string;
  description: string;
  instructor: string;
  location: string;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  maxCapacity: number;
  booked: number;
  waitlisted: number;
  spotsLeft: number;
  full: boolean;
  cancelled: boolean;
  waitlistEnabled: boolean;
  capacityOverridden: boolean;
  source: string;
  /** Who is signed up to teach it, if anyone. */
  teacher: { id: string; name: string } | null;
  /** True when the signed-in viewer is the one teaching it. */
  teaching: boolean;
  mySignup: { _id: string; status: "booked" | "waitlisted" } | null;
};

/**
 * GET /api/classes — the schedule with live signup counts.
 * Public (unauthenticated visitors can browse); `mySignup` is filled in for
 * signed-in members so the UI can render "Booked"/"Cancel" without a second
 * request.
 */
export const GET = handle(async (request: Request) => {
  await dbConnect();
  const query = parseQuery(request, classListQuerySchema);
  const viewer = await currentUser();
  const timeZone = env.gymTimezone;

  const today = toLocalDateString(new Date(), timeZone);
  const fromDate = query.from ?? today;
  const toDate = query.to ?? addDaysToDateString(fromDate, query.days ?? 21);
  if (toDate < fromDate) throw new ApiError(400, "`to` must not be before `from`.");

  const filter: Record<string, unknown> = {
    startsAt: {
      $gte: localDateTimeToUtc(fromDate, "00:00", timeZone),
      $lt: localDateTimeToUtc(addDaysToDateString(toDate, 1), "00:00", timeZone),
    },
  };
  if (query.includePast !== "true") {
    // Hide classes that already started unless explicitly asked for.
    filter.endsAt = { $gte: new Date() };
  }
  if (query.search) {
    filter.name = { $regex: escapeRegExp(query.search), $options: "i" };
  }

  const sessions = await ClassSession.find(filter).sort({ startsAt: 1 }).limit(query.limit).lean();
  const ids = sessions.map((session) => session._id);

  const counts = await Signup.aggregate<{ _id: { classId: Types.ObjectId; status: string }; count: number }>([
    { $match: { classId: { $in: ids }, status: { $in: ["booked", "waitlisted"] } } },
    { $group: { _id: { classId: "$classId", status: "$status" }, count: { $sum: 1 } } },
  ]);

  const countMap = new Map<string, { booked: number; waitlisted: number }>();
  for (const row of counts) {
    const key = String(row._id.classId);
    const entry = countMap.get(key) ?? { booked: 0, waitlisted: 0 };
    if (row._id.status === "booked") entry.booked = row.count;
    else entry.waitlisted = row.count;
    countMap.set(key, entry);
  }

  const mine = new Map<string, { _id: string; status: "booked" | "waitlisted" }>();
  if (viewer) {
    const signups = await Signup.find({
      classId: { $in: ids },
      userId: objectId(viewer.id, "userId"),
      status: { $in: ["booked", "waitlisted"] },
    })
      .select("classId status")
      .lean();
    for (const signup of signups) {
      mine.set(String(signup.classId), {
        _id: String(signup._id),
        status: signup.status as "booked" | "waitlisted",
      });
    }
  }

  const items: ClassListItem[] = sessions.map((session) => {
    const entry = countMap.get(String(session._id)) ?? { booked: 0, waitlisted: 0 };
    const spotsLeft = Math.max(0, session.maxCapacity - entry.booked);
    return {
      _id: String(session._id),
      name: session.name,
      description: session.description ?? "",
      instructor: session.instructor ?? "",
      location: session.location ?? "",
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      startsAt: session.startsAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      maxCapacity: session.maxCapacity,
      booked: entry.booked,
      waitlisted: entry.waitlisted,
      spotsLeft,
      full: spotsLeft === 0,
      cancelled: session.cancelled,
      waitlistEnabled: session.waitlistEnabled,
      capacityOverridden: session.capacityOverridden,
      source: session.source,
      teacher: session.teacherId ? { id: String(session.teacherId), name: session.instructor ?? "" } : null,
      teaching: Boolean(viewer && session.teacherId && String(session.teacherId) === viewer.id),
      mySignup: mine.get(String(session._id)) ?? null,
    };
  });

  return jsonOk({ timezone: timeZone, from: fromDate, to: toDate, classes: items });
});

/** POST /api/classes — admin-created custom class, optionally with an instructor. */
export const POST = handle(async (request: Request) => {
  await requireAdmin();
  const body = await parseBody(request, classCreateSchema);
  const timeZone = env.gymTimezone;

  if (body.endTime <= body.startTime) {
    throw new ApiError(400, "End time must be after start time.");
  }

  const startsAt = localDateTimeToUtc(body.date, body.startTime, timeZone);
  const endsAt = localDateTimeToUtc(body.date, body.endTime, timeZone);
  const teacher = body.teacherId ? await findTeacher(objectId(body.teacherId, "teacherId")) : null;

  const session = await ClassSession.create({
    sourceId: `manual:${crypto.randomUUID()}`,
    source: "manual",
    name: body.name,
    description: body.description ?? "",
    instructor: teacher?.name ?? body.instructor ?? "",
    teacherId: teacher?._id ?? null,
    location: body.location ?? "",
    startsAt,
    endsAt,
    date: body.date,
    startTime: body.startTime,
    endTime: body.endTime,
    dayOfWeek: localDayOfWeek(startsAt, timeZone),
    timezone: timeZone,
    maxCapacity: body.maxCapacity,
    capacityOverridden: true,
    detailsOverridden: true,
    waitlistEnabled: body.waitlistEnabled ?? true,
  });

  return jsonOk({ _id: String(session._id), name: session.name, startsAt: session.startsAt }, 201);
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
