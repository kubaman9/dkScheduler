import { handle, jsonOk, objectId, requireStaff } from "@/lib/api";
import { Punch } from "@/lib/models/Punch";
import { env } from "@/lib/env";
import { payPeriodFor, buildShifts } from "@/lib/timesheets";
import { latestPunch } from "@/lib/punches";

/** GET /api/punches/status — what the clock widget needs on load. */
export const GET = handle(async () => {
  const user = await requireStaff();
  const userId = objectId(user.id, "userId");

  const last = await latestPunch(userId);
  const period = payPeriodFor(new Date(), {
    type: env.payPeriodType,
    anchor: env.payPeriodAnchor,
    timeZone: env.gymTimezone,
  });

  const punches = await Punch.find({
    userId,
    deletedAt: null,
    timestamp: { $gte: period.start, $lt: period.endExclusive },
  })
    .sort({ timestamp: 1 })
    .lean();

  const summary = buildShifts(
    punches.map((punch) => ({
      _id: String(punch._id),
      type: punch.type as "in" | "out",
      timestamp: punch.timestamp,
      location: punch.location ?? "",
    })),
  );

  return jsonOk({
    openShift: last?.type === "in",
    since: last?.type === "in" ? last.timestamp : null,
    lastPunch: last ? { type: last.type, timestamp: last.timestamp } : null,
    period: { label: period.label, start: period.start.toISOString(), endExclusive: period.endExclusive.toISOString() },
    periodHours: summary.totalHours,
    timezone: env.gymTimezone,
  });
});
