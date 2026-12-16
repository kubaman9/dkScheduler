import test from "node:test";
import assert from "node:assert/strict";
import {
  buildClassesReport,
  buildHoursReport,
  buildMastersReport,
  reportToCsv,
  type ReportClass,
  type ReportPerson,
} from "../src/lib/reports.ts";

const now = new Date("2026-12-14T18:00:00Z");
const range = { from: "2026-12-01", to: "2026-12-31" };
const at = (iso: string, hours = 1): { startsAt: Date; endsAt: Date } => {
  const startsAt = new Date(iso);
  return { startsAt, endsAt: new Date(startsAt.getTime() + hours * 3_600_000) };
};
const cls = (name: string, iso: string, extra: Partial<ReportClass> = {}, hours = 1): ReportClass => ({
  name,
  ...at(iso, hours),
  cancelled: false,
  teacherId: null,
  assistantIds: [],
  ...extra,
});

const people: ReportPerson[] = [
  { id: "a", name: "Sam Rivera", email: "sam@example.com", role: "staff", active: true },
  { id: "b", name: "Chris Park", email: "chris@example.com", role: "staff", active: true },
  { id: "m1", name: "Alex Novak", email: "alex@example.com", role: "masters", active: true },
  { id: "m2", name: "Taylor Brooks", email: "taylor@example.com", role: "masters", active: true },
  { id: "m3", name: "Old Member", email: "old@example.com", role: "masters", active: false },
];
const peopleMap = new Map(people.map((p) => [p.id, p]));

const classes: ReportClass[] = [
  cls("Kids Karate", "2026-12-02T23:00:00Z", {
    teacherId: "a",
    assistantIds: ["m1"],
    attendance: { teacher: "attended", actualMinutes: 50, assistants: [{ userId: "m1", status: "attended" }] },
  }),
  cls("Kids Karate", "2026-12-09T23:00:00Z", { teacherId: "a" }, 1.5),
  cls("Kids Karate", "2026-12-16T23:00:00Z", { teacherId: "a", assistantIds: ["m1", "m2"] }),
  cls("Kickboxing", "2026-12-03T00:00:00Z", {
    teacherId: "b",
    attendance: { teacher: "attended", actualMinutes: null, assistants: [] },
  }),
  cls("Kickboxing", "2026-12-17T00:00:00Z"),
  cls("Kickboxing", "2026-12-10T00:00:00Z", { teacherId: "b", cancelled: true, assistantIds: ["m2"] }),
];

test("hours report pays confirmed time, flags unchecked classes and skips cancelled ones", () => {
  const report = buildHoursReport(classes, peopleMap, range, now);
  assert.equal(report.kind, "hours");
  assert.deepEqual(report.columns.slice(0, 2), ["Instructor", "Email"]);
  // Sorted by name: Chris, then Sam.
  assert.deepEqual(report.rows[0], ["Chris Park", "chris@example.com", 1, "1.00", "1.00", 0, "0.00"]);
  // Sam's first class was checked at 50 minutes; the second is still waiting for a check.
  assert.deepEqual(report.rows[1], ["Sam Rivera", "sam@example.com", 2, "2.50", "0.83", 1, "1.00"]);
  assert.deepEqual(report.total, ["Total", "", 3, "3.50", "1.83", 1, "1.00"]);
  assert.equal(report.summary.find((s) => s.label === "Hours held")?.value, "3.50");
  assert.equal(report.summary.find((s) => s.label === "Confirmed hours")?.value, "1.83");
  assert.match(report.note, /1 finished class still needs an attendance check/);
  assert.equal(report.label, "2026-12-01 to 2026-12-31");
});

test("classes report counts runs, coverage and cancellations per class", () => {
  const report = buildClassesReport(classes, range, now);
  assert.deepEqual(report.rows[0], ["Kids Karate", 3, "3.50", 3, 0, 0, 3]);
  assert.deepEqual(report.rows[1], ["Kickboxing", 2, "2.00", 1, 1, 1, 0]);
  assert.deepEqual(report.total, ["Total", 5, "5.50", 4, 1, 1, 3]);
  assert.match(report.note, /1 upcoming class still needs an instructor/);
});

test("masters report credits only confirmed assists, for active members only", () => {
  const report = buildMastersReport(classes, people, range, 2, now);
  assert.deepEqual(report.rows, [
    ["Alex Novak", "alex@example.com", 1, 0, 0, 1],
    ["Taylor Brooks", "taylor@example.com", 0, 0, 0, 1],
  ]);
  assert.deepEqual(report.total, ["Total", "", 1, 0, 0, 2]);
  assert.equal(report.summary.find((s) => s.label === "With none")?.value, "0");
});

test("empty ranges have no totals line", () => {
  assert.equal(buildHoursReport([], peopleMap, range, now).total, null);
  assert.equal(buildClassesReport([], range, now).rows.length, 0);
});

test("CSV escapes commas and quotes and blocks spreadsheet formulas", () => {
  const report = buildClassesReport(
    [cls('Open Mat, "All levels"', "2026-12-02T23:00:00Z"), cls("=HYPERLINK(1)", "2026-12-03T23:00:00Z")],
    range,
    now,
  );
  const lines = reportToCsv(report).split("\n");
  assert.equal(lines[0], "Class,Times run,Hours,With instructor,No instructor,Cancelled,Assists");
  assert.ok(lines.includes('"Open Mat, ""All levels""",1,1.00,0,1,0,0'));
  assert.ok(lines.includes("'=HYPERLINK(1),1,1.00,0,1,0,0"));
  assert.equal(lines.at(-1), "Total,2,2.00,0,2,0,0");
});
