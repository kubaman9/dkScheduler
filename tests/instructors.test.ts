import test from "node:test";
import assert from "node:assert/strict";
import { attendanceFor, coTeacherIdsOf, instructorIds, isInstructor } from "../src/lib/instructors.ts";
import { buildHoursReport, type ReportClass, type ReportPerson } from "../src/lib/reports.ts";

test("instructorIds lists the lead first and drops repeats", () => {
  const cls = { teacherId: "a", coTeacherIds: ["b", "a", "c", "b"] };
  assert.deepEqual(instructorIds(cls), ["a", "b", "c"]);
  assert.deepEqual(coTeacherIdsOf(cls), ["b", "c"]);
  assert.ok(isInstructor(cls, "c"));
  assert.ok(!isInstructor(cls, "z"));
  assert.deepEqual(instructorIds({ teacherId: null, coTeacherIds: [] }), []);
});

test("attendanceFor reads the lead's check and each extra instructor's own check", () => {
  const cls = {
    teacherId: "a",
    coTeacherIds: ["b", "c"],
    attendance: { teacher: "attended", actualMinutes: 45, coTeachers: [{ userId: "b", status: "no-show" }] },
  };
  assert.deepEqual(attendanceFor(cls, "a"), { teacher: "attended", actualMinutes: 45 });
  assert.deepEqual(attendanceFor(cls, "b"), { teacher: "no-show", actualMinutes: 45 });
  // Checked class, but nothing recorded for this extra instructor yet.
  assert.deepEqual(attendanceFor(cls, "c"), { teacher: null, actualMinutes: 45 });
  assert.equal(attendanceFor({ teacherId: "a", attendance: null }, "a"), null);
});

test("hours report gives every instructor on a class its hours", () => {
  const now = new Date("2026-12-14T18:00:00Z");
  const start = (iso: string) => new Date(iso);
  const classes: ReportClass[] = [
    {
      name: "Sparring",
      startsAt: start("2026-12-02T23:00:00Z"),
      endsAt: start("2026-12-03T00:00:00Z"),
      cancelled: false,
      teacherId: "a",
      coTeacherIds: ["b"],
      assistantIds: [],
      attendance: {
        teacher: "attended",
        actualMinutes: null,
        assistants: [],
        coTeachers: [{ userId: "b", status: "attended" }],
      },
    },
    {
      name: "Sparring",
      startsAt: start("2026-12-16T23:00:00Z"),
      endsAt: start("2026-12-17T00:30:00Z"),
      cancelled: false,
      teacherId: "a",
      coTeacherIds: ["b"],
      assistantIds: [],
    },
  ];
  const people: ReportPerson[] = [
    { id: "a", name: "Sam Rivera", email: "sam@example.com", role: "staff", active: true },
    { id: "b", name: "Chris Park", email: "chris@example.com", role: "staff", active: true },
  ];
  const report = buildHoursReport(classes, new Map(people.map((p) => [p.id, p])), { from: "2026-12-01", to: "2026-12-31" }, now);
  assert.deepEqual(report.rows, [
    ["Chris Park", "chris@example.com", 1, "1.00", "1.00", 0, "1.50"],
    ["Sam Rivera", "sam@example.com", 1, "1.00", "1.00", 0, "1.50"],
  ]);
  assert.deepEqual(report.total, ["Total", "", 2, "2.00", "2.00", 0, "3.00"]);
});
