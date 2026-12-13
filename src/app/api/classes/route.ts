import { ApiError, handle, jsonOk, objectId, parseBody, parseQuery, requireAdmin, requireMember } from "@/lib/api";
import { User } from "@/lib/models/User";
import { MAX_ASSISTANTS_PER_CLASS } from "@/lib/masters";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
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
  /** Length in hours, which is what an instructor is paid for. */
  hours: number;
  cancelled: boolean;
  source: string;
  /** Who is signed up to teach it, if anyone. */
  teacher: { id: string; name: string } | null;
  /** True when the signed-in viewer is the one teaching it. */
  teaching: boolean;
  /** Masters Club members signed up to assist. */
  assistants: Array<{ id: string; name: string }>;
  /** True when the signed-in viewer is assisting it. */
  assisting: boolean;
  /** Assistant spots left. */
  assistSpotsLeft: number;
};

/**
 * GET /api/classes — the schedule, with who teaches each class.
 * Instructors, admins and Masters Club members.
 */
export const GET = handle(async (request: Request) => {
  const viewer = await requireMember();
  await dbConnect();
  const query = parseQuery(request, classListQuerySchema);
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
  const assistantIds = [...new Set(sessions.flatMap((s) => (s.assistantIds ?? []).map(String)))];
  const assistantUsers = assistantIds.length
    ? await User.find({ _id: { $in: assistantIds } }).select("name").lean()
    : [];
  const assistantNames = new Map(assistantUsers.map((u) => [String(u._id), u.name]));
  const items: ClassListItem[] = sessions.map((session) => {
    const assistants = (session.assistantIds ?? []).map((id) => ({
      id: String(id),
      name: assistantNames.get(String(id)) ?? "Unknown",
    }));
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
      hours: Math.round(((session.endsAt.getTime() - session.startsAt.getTime()) / 3_600_000) * 100) / 100,
      cancelled: session.cancelled,
      source: session.source,
      teacher: session.teacherId ? { id: String(session.teacherId), name: session.instructor ?? "" } : null,
      teaching: Boolean(session.teacherId && String(session.teacherId) === viewer.id),
      assistants,
      assisting: assistants.some((a) => a.id === viewer.id),
      assistSpotsLeft: Math.max(0, MAX_ASSISTANTS_PER_CLASS - assistants.length),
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
    detailsOverridden: true,
  });

  return jsonOk({ _id: String(session._id), name: session.name, startsAt: session.startsAt }, 201);
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
