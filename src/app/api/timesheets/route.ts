import { ApiError, handle, jsonOk, objectId, parseQuery, requireStaff } from "@/lib/api";
import { Punch } from "@/lib/models/Punch";
import { User } from "@/lib/models/User";
import { env } from "@/lib/env";
import { buildShifts, payPeriodFor, type PunchLike } from "@/lib/timesheets";
import { addDaysToDateString, localDateTimeToUtc } from "@/lib/time";
import { timesheetQuerySchema } from "@/lib/validation";

export type TimesheetRow = {
  userId: string;
  userName: string;
  userEmail: string;
  totalHours: number;
  openShift: boolean;
  shifts: Array<{
    clockInId: string;
    clockIn: string;
    clockOutId: string | null;
    clockOut: string | null;
    hours: number;
    open: boolean;
    location: string;
    edited: boolean;
  }>;
  orphanPunches: Array<{ _id: string; type: "in" | "out"; timestamp: string }>;
};

/**
 * GET /api/timesheets — shifts and totals for a pay period.
 * Staff get their own row; admins get every staff member's.
 */
export const GET = handle(async (request: Request) => {
  const viewer = await requireStaff();
  const query = parseQuery(request, timesheetQuerySchema);
  const timeZone = env.gymTimezone;

  let start: Date;
  let endExclusive: Date;
  let label: string;

  if (query.from && query.to) {
    if (query.to < query.from) throw new ApiError(400, "`to` must not be before `from`.");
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

  const filter: Record<string, unknown> = {
    deletedAt: null,
    timestamp: { $gte: start, $lt: endExclusive },
  };

  if (viewer.role === "admin") {
    if (query.userId && query.userId !== "all") filter.userId = objectId(query.userId, "userId");
  } else {
    if (query.userId && query.userId !== viewer.id) {
      throw new ApiError(403, "You can only view your own timesheet.");
    }
    filter.userId = objectId(viewer.id, "userId");
  }

  const punches = await Punch.find(filter).sort({ timestamp: 1 }).limit(5000).lean();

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

  const rows: TimesheetRow[] = [...byUser.entries()].map(([userId, userPunches]) => {
    const summary = buildShifts(userPunches);
    return {
      userId,
      userName: userMap.get(userId)?.name ?? "Unknown",
      userEmail: userMap.get(userId)?.email ?? "",
      totalHours: summary.totalHours,
      openShift: summary.shifts.some((shift) => shift.open),
      shifts: summary.shifts.map((shift) => ({
        clockInId: shift.clockIn._id,
        clockIn: new Date(shift.clockIn.timestamp).toISOString(),
        clockOutId: shift.clockOut?._id ?? null,
        clockOut: shift.clockOut ? new Date(shift.clockOut.timestamp).toISOString() : null,
        hours: Math.round((shift.durationMs / 3_600_000) * 100) / 100,
        open: shift.open,
        location: shift.clockIn.location ?? "",
        edited:
          Boolean((shift.clockIn as { edited?: boolean }).edited) ||
          Boolean((shift.clockOut as { edited?: boolean } | null)?.edited),
      })),
      orphanPunches: summary.orphans.map((punch) => ({
        _id: punch._id,
        type: punch.type,
        timestamp: new Date(punch.timestamp).toISOString(),
      })),
    };
  });

  rows.sort((a, b) => a.userName.localeCompare(b.userName));

  return jsonOk({
    period: { start: start.toISOString(), endExclusive: endExclusive.toISOString(), label },
    payPeriodType: env.payPeriodType,
    timezone: timeZone,
    totalHours: Math.round(rows.reduce((sum, row) => sum + row.totalHours, 0) * 100) / 100,
    rows,
  });
});
