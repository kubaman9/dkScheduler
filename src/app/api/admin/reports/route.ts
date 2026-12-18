import { handle, jsonOk, parseQuery, requireAdmin } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { loadCoverage } from "@/lib/coverage";
import { getRules } from "@/lib/rules";
import { effectiveRoles } from "@/lib/roles";
import { resolveReportRange } from "@/lib/report-range";
import {
  buildClassesReport,
  buildCoverageReport,
  buildHoursReport,
  buildMastersReport,
  reportToCsv,
  type Report,
  type ReportClass,
  type ReportPerson,
} from "@/lib/reports";
import { reportQuerySchema } from "@/lib/validation";

/**
 * GET /api/admin/reports?type=hours|classes|masters|coverage&preset=pay|lastpay|month|lastmonth|custom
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
    .select("name startsAt endsAt cancelled teacherId coTeacherIds assistantIds attendance")
    .sort({ startsAt: 1 })
    .limit(10000)
    .lean();
  const classes: ReportClass[] = docs.map((c) => ({
    name: c.name,
    startsAt: new Date(c.startsAt),
    endsAt: new Date(c.endsAt),
    cancelled: Boolean(c.cancelled),
    teacherId: c.teacherId ? String(c.teacherId) : null,
    coTeacherIds: (c.coTeacherIds ?? []).map(String),
    assistantIds: (c.assistantIds ?? []).map(String),
    attendance: c.attendance
      ? {
          teacher: c.attendance.teacher ?? null,
          actualMinutes: c.attendance.actualMinutes ?? null,
          assistants: (c.attendance.assistants ?? []).map((a) => ({ userId: String(a.userId), status: a.status })),
          coTeachers: (c.attendance.coTeachers ?? []).map((a) => ({ userId: String(a.userId), status: a.status })),
        }
      : null,
  }));

  const users = await User.find({}).select("name email role roles active").lean();
  const people: ReportPerson[] = users.map((u) => ({
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    roles: effectiveRoles(u.role, u.roles),
    active: u.active !== false,
  }));

  const span = { from: range.from, to: range.to };
  const rules = await getRules();
  let report: Report;
  if (query.type === "classes") report = buildClassesReport(classes, span, now);
  else if (query.type === "masters")
    report = buildMastersReport(classes, people, span, rules.mastersMonthlyAssists, now);
  else if (query.type === "coverage") {
    const items = await loadCoverage({
      start: range.start,
      endExclusive: range.endExclusive,
      assistantsPerClass: rules.assistantsPerClass,
      now,
    });
    report = buildCoverageReport(
      items.map((i) => ({
        date: i.date,
        startTime: i.startTime,
        name: i.name,
        teacher: i.teacher?.name ?? null,
        status: i.status,
        assistants: i.assistants.length,
        assistantCapacity: i.assistantCapacity,
        flags: i.flags,
        note: [
          i.coverageRequest ? `Cover asked by ${i.coverageRequest.name}` : "",
          i.dropRequests.length ? `Drop asked by ${i.dropRequests.map((d) => d.name).join(", ")}` : "",
          i.attendance?.actualMinutes != null ? `Worked ${i.attendance.actualMinutes} min` : "",
        ]
          .filter(Boolean)
          .join("; "),
      })),
      span,
      now,
    );
  } else report = buildHoursReport(classes, new Map(people.map((p) => [p.id, p])), span, now);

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
