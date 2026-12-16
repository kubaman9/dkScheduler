import test from "node:test";
import assert from "node:assert/strict";
import { payPeriodFor, summarizeTeaching, teachingToCsv } from "../src/lib/timesheets.ts";

const CHICAGO = "America/Chicago";

function cls(id: string, startIso: string, endIso: string, cancelled = false) {
  return {
    _id: id,
    name: `Class ${id}`,
    date: startIso.slice(0, 10),
    startTime: "17:00",
    endTime: "18:00",
    startsAt: startIso,
    endsAt: endIso,
    cancelled,
  };
}

test("summarizeTeaching counts finished classes as taught hours", () => {
  const now = new Date("2026-08-05T12:00:00Z");
  const summary = summarizeTeaching(
    [
      cls("1", "2026-08-03T22:00:00Z", "2026-08-03T22:50:00Z"),
      cls("2", "2026-08-04T22:00:00Z", "2026-08-04T23:10:00Z"),
      cls("3", "2026-08-06T22:00:00Z", "2026-08-06T23:00:00Z"),
    ],
    now,
  );

  assert.equal(summary.lines.length, 3);
  assert.equal(summary.taughtHours, 2);
  assert.equal(summary.scheduledHours, 1);
  assert.deepEqual(
    summary.lines.map((line) => line.status),
    ["taught", "taught", "upcoming"],
  );
});

test("summarizeTeaching skips cancelled classes and flags one under way", () => {
  const now = new Date("2026-08-03T22:30:00Z");
  const summary = summarizeTeaching(
    [
      cls("1", "2026-08-03T22:00:00Z", "2026-08-03T23:00:00Z"),
      cls("2", "2026-08-02T22:00:00Z", "2026-08-02T23:00:00Z", true),
    ],
    now,
  );

  assert.equal(summary.lines.length, 1);
  assert.equal(summary.lines[0].status, "in progress");
  assert.equal(summary.taughtHours, 0);
  assert.equal(summary.scheduledHours, 1);
});

test("summarizeTeaching is order-independent", () => {
  const now = new Date("2026-08-10T00:00:00Z");
  const a = cls("1", "2026-08-03T22:00:00Z", "2026-08-03T23:00:00Z");
  const b = cls("2", "2026-08-01T22:00:00Z", "2026-08-01T22:30:00Z");
  assert.deepEqual(summarizeTeaching([a, b], now), summarizeTeaching([b, a], now));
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

test("teachingToCsv escapes separators", () => {
  const csv = teachingToCsv([
    {
      userName: 'Doe, "Jane"',
      userEmail: "jane@example.com",
      date: "2026-08-03",
      className: "Sparring",
      start: "5:00 PM",
      end: "6:00 PM",
      hours: 1,
      status: "taught",
    },
  ]);

  const [header, row] = csv.split("\n");
  assert.equal(header, "Name,Email,Date,Class,Start,End,Hours,Status,Check,Paid hours");
  assert.ok(row.startsWith('"Doe, ""Jane"""'));
  assert.ok(row.endsWith(",1.00,taught,,0.00"));
});
