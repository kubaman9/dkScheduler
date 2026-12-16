import { handle, objectId, parseQuery, requireAdmin } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { loadTeachingRows, resolvePeriod } from "@/lib/teaching";
import { teachingToCsv } from "@/lib/timesheets";
import { timesheetQuerySchema } from "@/lib/validation";

/**
 * GET /api/timesheets/export — payroll CSV of classes taught in a period (admin only).
 * "Paid hours" counts only hours an admin confirmed after the class.
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  await dbConnect();
  const query = parseQuery(request, timesheetQuerySchema);
  const period = resolvePeriod(query);
  const teachers = query.userId && query.userId !== "all" ? [objectId(query.userId, "userId")] : "all";
  const rows = await loadTeachingRows(period, teachers);

  const csvRows = rows.flatMap((row) =>
    row.lines.map((line) => ({
      userName: row.userName,
      userEmail: row.userEmail,
      date: line.date,
      className: line.name,
      start: line.startTime,
      end: line.endTime,
      hours: line.hours,
      status: line.status,
      check: line.check,
      paidHours: line.paidHours,
    })),
  );

  return new Response(teachingToCsv(csvRows), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="timesheet_${period.fileLabel}.csv"`,
    },
  });
});
