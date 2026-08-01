import { ApiError, handle, objectId, parseQuery, requireAdmin } from "@/lib/api";
import { Punch } from "@/lib/models/Punch";
import { User } from "@/lib/models/User";
import { env } from "@/lib/env";
import { buildShifts, payPeriodFor, shiftsToCsv, type PunchLike } from "@/lib/timesheets";
import { addDaysToDateString, localDateTimeToUtc, toLocalDateString, formatDateTime } from "@/lib/time";
import { timesheetQuerySchema } from "@/lib/validation";

/** GET /api/timesheets/export — payroll CSV for a period (admin only). */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  const query = parseQuery(request, timesheetQuerySchema);
  const timeZone = env.gymTimezone;

  let start: Date;
  let endExclusive: Date;
  let label: string;

  if (query.from && query.to) {
    if (query.to < query.from) throw new ApiError(400, "`to` must not be before `from`.");
    start = localDateTimeToUtc(query.from, "00:00", timeZone);
    endExclusive = localDateTimeToUtc(addDaysToDateString(query.to, 1), "00:00", timeZone);
    label = `${query.from}_${query.to}`;
  } else {
    const period = payPeriodFor(
      new Date(),
      { type: env.payPeriodType, anchor: env.payPeriodAnchor, timeZone },
      query.offset,
    );
    start = period.start;
    endExclusive = period.endExclusive;
    label = `${period.startDate}_${period.endDate}`;
  }

  const filter: Record<string, unknown> = {
    deletedAt: null,
    timestamp: { $gte: start, $lt: endExclusive },
  };
  if (query.userId && query.userId !== "all") filter.userId = objectId(query.userId, "userId");

  const punches = await Punch.find(filter).sort({ timestamp: 1 }).limit(10_000).lean();

  const byUser = new Map<string, Array<PunchLike & { edited: boolean }>>();
  for (const punch of punches) {
    const key = String(punch.userId);
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key)!.push({
      _id: String(punch._id),
      type: punch.type as "in" | "out",
      timestamp: punch.timestamp,
      location: punch.location ?? "",
      edited: Boolean(punch.editedAt),
    });
  }

  const users = await User.find({ _id: { $in: [...byUser.keys()] } })
    .select("name email")
    .lean();
  const userMap = new Map(users.map((entry) => [String(entry._id), entry]));

  const rows = [];
  for (const [userId, userPunches] of byUser) {
    const summary = buildShifts(userPunches);
    for (const shift of summary.shifts) {
      rows.push({
        userName: userMap.get(userId)?.name ?? "Unknown",
        userEmail: userMap.get(userId)?.email ?? "",
        date: toLocalDateString(new Date(shift.clockIn.timestamp), timeZone),
        clockIn: formatDateTime(shift.clockIn.timestamp, timeZone),
        clockOut: shift.clockOut ? formatDateTime(shift.clockOut.timestamp, timeZone) : "(still clocked in)",
        hours: Math.round((shift.durationMs / 3_600_000) * 100) / 100,
        location: shift.clockIn.location ?? "",
        edited:
          Boolean((shift.clockIn as { edited?: boolean }).edited) ||
          Boolean((shift.clockOut as { edited?: boolean } | null)?.edited),
      });
    }
  }

  rows.sort((a, b) => a.userName.localeCompare(b.userName) || a.clockIn.localeCompare(b.clockIn));

  return new Response(shiftsToCsv(rows), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="timesheet_${label}.csv"`,
    },
  });
});
