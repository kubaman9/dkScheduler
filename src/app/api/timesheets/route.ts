import { ApiError, handle, isAdminUser, jsonOk, objectId, parseQuery, requireStaff } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { env } from "@/lib/env";
import { loadTeachingRows, resolvePeriod, type TeachingRow } from "@/lib/teaching";
import { timesheetQuerySchema } from "@/lib/validation";

export type TimesheetRow = TeachingRow;

/**
 * GET /api/timesheets — hours for a pay period, built from the classes each
 * instructor is signed up to teach. Staff get their own row; admins get all.
 */
export const GET = handle(async (request: Request) => {
  const viewer = await requireStaff();
  await dbConnect();
  const query = parseQuery(request, timesheetQuerySchema);
  const period = resolvePeriod(query);

  let teachers: Parameters<typeof loadTeachingRows>[1];
  if (isAdminUser(viewer)) {
    teachers = query.userId && query.userId !== "all" ? [objectId(query.userId, "userId")] : "all";
  } else {
    if (query.userId && query.userId !== viewer.id) {
      throw new ApiError(403, "You can only view your own timesheet.");
    }
    teachers = [objectId(viewer.id, "userId")];
  }

  const rows = await loadTeachingRows(period, teachers);
  const sum = (key: "taughtHours" | "confirmedHours" | "awaitingCheckHours" | "scheduledHours") =>
    Math.round(rows.reduce((total, row) => total + row[key], 0) * 100) / 100;

  return jsonOk({
    period: { start: period.start.toISOString(), endExclusive: period.endExclusive.toISOString(), label: period.label },
    payPeriodType: env.payPeriodType,
    timezone: env.gymTimezone,
    taughtHours: sum("taughtHours"),
    confirmedHours: sum("confirmedHours"),
    awaitingCheckHours: sum("awaitingCheckHours"),
    scheduledHours: sum("scheduledHours"),
    rows,
  });
});
