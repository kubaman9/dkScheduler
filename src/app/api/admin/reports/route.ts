import { handle, jsonOk, parseQuery, requireAdmin } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { getMastersRequirement } from "@/lib/masters";
import { resolveReportRange } from "@/lib/report-range";
import {
  buildClassesReport,
  buildHoursReport,
  buildMastersReport,
  reportToCsv,
  type Report,
  type ReportClass,
  type ReportPerson,
} from "@/lib/reports";
import { reportQuerySchema } from "@/lib/validation";

/**
 * GET /api/admin/reports?type=hours|classes|masters&preset=pay|lastpay|month|lastmonth|custom
 *   [&from=YYYY-MM-DD&to=YYYY-MM-DD][&format=csv]
 * Admin only. Returns the report as JSON, or as a CSV download.
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  await dbConnect();
  const query = parseQuery(request, reportQuerySchema);
  const now = new Date();
  const range = resolveReportRange(query.preset, { from: query.from, to: query.to }, now);

  const docs = await ClassSession.find({ startsAt: { $gte: range.start, $lt: range.endExclusive } })
    .select("name startsAt endsAt cancelled teacherId assistantIds")
    .sort({ startsAt: 1 })
    .limit(10000)
    .lean();
  const classes: ReportClass[] = docs.map((c) => ({
    name: c.name,
    startsAt: new Date(c.startsAt),
    endsAt: new Date(c.endsAt),
    cancelled: Boolean(c.cancelled),
    teacherId: c.teacherId ? String(c.teacherId) : null,
    assistantIds: (c.assistantIds ?? []).map(String),
  }));

  const users = await User.find({ role: { $in: ["staff", "admin", "masters"] } })
    .select("name email role active")
    .lean();
  const people: ReportPerson[] = users.map((u) => ({
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    active: u.active !== false,
  }));

  const span = { from: range.from, to: range.to };
  let report: Report;
  if (query.type === "classes") report = buildClassesReport(classes, span, now);
  else if (query.type === "masters")
    report = buildMastersReport(classes, people, span, await getMastersRequirement(), now);
  else report = buildHoursReport(classes, new Map(people.map((p) => [p.id, p])), span, now);

  if (query.format === "csv") {
    return new Response(reportToCsv(report), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="dk_${report.kind}_${range.from}_${range.to}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  return jsonOk(report);
});
