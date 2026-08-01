import test from "node:test";
import assert from "node:assert/strict";
import { buildShifts, payPeriodFor, shiftsToCsv } from "../src/lib/timesheets.ts";

const CHICAGO = "America/Chicago";

function punch(id: string, type: "in" | "out", iso: string) {
  return { _id: id, type, timestamp: iso };
}

test("buildShifts pairs punches and totals hours", () => {
  const summary = buildShifts([
    punch("1", "in", "2026-08-03T14:00:00Z"),
    punch("2", "out", "2026-08-03T18:30:00Z"),
    punch("3", "in", "2026-08-04T14:00:00Z"),
    punch("4", "out", "2026-08-04T16:00:00Z"),
  ]);

  assert.equal(summary.shifts.length, 2);
  assert.equal(summary.orphans.length, 0);
  assert.equal(summary.totalHours, 6.5);
});

test("buildShifts treats a trailing clock-in as an open shift", () => {
  const now = new Date("2026-08-03T16:00:00Z");
  const summary = buildShifts([punch("1", "in", "2026-08-03T14:00:00Z")], now);

  assert.equal(summary.shifts.length, 1);
  assert.equal(summary.shifts[0].open, true);
  assert.equal(summary.shifts[0].clockOut, null);
  assert.equal(summary.totalHours, 2);
});

test("buildShifts reports unmatched punches instead of guessing", () => {
  const summary = buildShifts([
    punch("1", "out", "2026-08-03T12:00:00Z"), // out with no in
    punch("2", "in", "2026-08-03T14:00:00Z"),
    punch("3", "in", "2026-08-03T15:00:00Z"), // double in
    punch("4", "out", "2026-08-03T16:00:00Z"),
  ]);

  assert.equal(summary.shifts.length, 1);
  assert.equal(summary.shifts[0].clockIn._id, "3");
  assert.deepEqual(
    summary.orphans.map((entry) => entry._id),
    ["1", "2"],
  );
  assert.equal(summary.totalHours, 1);
});

test("buildShifts is order-independent", () => {
  const ordered = buildShifts([punch("1", "in", "2026-08-03T14:00:00Z"), punch("2", "out", "2026-08-03T15:00:00Z")]);
  const shuffled = buildShifts([punch("2", "out", "2026-08-03T15:00:00Z"), punch("1", "in", "2026-08-03T14:00:00Z")]);
  assert.equal(ordered.totalHours, shuffled.totalHours);
  assert.equal(shuffled.shifts.length, 1);
});

test("biweekly pay periods step in 14-day blocks from the anchor", () => {
  const options = { type: "biweekly" as const, anchor: "2024-01-01", timeZone: CHICAGO };
  const period = payPeriodFor(new Date("2026-08-05T12:00:00Z"), options);

  assert.equal(period.startDate, "2026-07-27");
  assert.equal(period.endDate, "2026-08-09");

  const previous = payPeriodFor(new Date("2026-08-05T12:00:00Z"), options, -1);
  assert.equal(previous.startDate, "2026-07-13");
  assert.equal(previous.endDate, "2026-07-26");

  // Period bounds are local midnight in the gym's timezone (CDT = UTC-5).
  assert.equal(period.start.toISOString(), "2026-07-27T05:00:00.000Z");
  assert.equal(period.endExclusive.toISOString(), "2026-08-10T05:00:00.000Z");
});

test("weekly and semimonthly pay periods", () => {
  const weekly = payPeriodFor(new Date("2026-08-05T12:00:00Z"), {
    type: "weekly",
    anchor: "2024-01-01",
    timeZone: CHICAGO,
  });
  assert.equal(weekly.startDate, "2026-08-03");
  assert.equal(weekly.endDate, "2026-08-09");

  const options = { type: "semimonthly" as const, anchor: "2024-01-01", timeZone: CHICAGO };
  const firstHalf = payPeriodFor(new Date("2026-08-05T12:00:00Z"), options);
  assert.equal(firstHalf.startDate, "2026-08-01");
  assert.equal(firstHalf.endDate, "2026-08-15");

  const secondHalf = payPeriodFor(new Date("2026-08-20T12:00:00Z"), options);
  assert.equal(secondHalf.startDate, "2026-08-16");
  assert.equal(secondHalf.endDate, "2026-08-31");

  // Stepping back from the second half lands on the first, then on July.
  assert.equal(payPeriodFor(new Date("2026-08-20T12:00:00Z"), options, -1).startDate, "2026-08-01");
  assert.equal(payPeriodFor(new Date("2026-08-20T12:00:00Z"), options, -2).startDate, "2026-07-16");
  assert.equal(payPeriodFor(new Date("2026-01-05T12:00:00Z"), options, -1).startDate, "2025-12-16");
});

test("shiftsToCsv escapes separators", () => {
  const csv = shiftsToCsv([
    {
      userName: 'Doe, "Jane"',
      userEmail: "jane@example.com",
      date: "2026-08-03",
      clockIn: "Mon, Aug 3, 9:00 AM",
      clockOut: "Mon, Aug 3, 1:30 PM",
      hours: 4.5,
      location: "Front desk",
      edited: true,
    },
  ]);

  const [header, row] = csv.split("\n");
  assert.equal(header, "Name,Email,Date,Clock in,Clock out,Hours,Location,Edited");
  assert.ok(row.startsWith('"Doe, ""Jane"""'));
  assert.ok(row.endsWith(",4.50,Front desk,yes"));
});
