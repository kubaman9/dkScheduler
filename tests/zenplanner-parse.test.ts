import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  addMinutesToClockString,
  parseLongDate,
  parseMonthCalendar,
  parseOccurrenceDetail,
  parseTimeRange,
  splitTimeAndName,
} from "../src/lib/zenplanner/parse.ts";

const here = dirname(fileURLToPath(import.meta.url));
const monthHtml = readFileSync(join(here, "fixtures/calendar-month.html"), "utf8");
const detailHtml = readFileSync(join(here, "fixtures/enrollment.html"), "utf8");

test("splitTimeAndName handles ZenPlanner's inconsistent time prefixes", () => {
  assert.deepEqual(splitTimeAndName("9AM Tiger Tots (ages 4.5 & up)"), {
    startTime: "09:00",
    name: "Tiger Tots (ages 4.5 & up)",
  });
  assert.deepEqual(splitTimeAndName("9:40 AM Mighty Kickers (ages 6-8yrs)"), {
    startTime: "09:40",
    name: "Mighty Kickers (ages 6-8yrs)",
  });
  assert.deepEqual(splitTimeAndName("6:25 PM Advanced Belts"), { startTime: "18:25", name: "Advanced Belts" });
  assert.deepEqual(splitTimeAndName("12:15 AM Late Night"), { startTime: "00:15", name: "Late Night" });
  assert.deepEqual(splitTimeAndName("12 PM Lunch Sparring"), { startTime: "12:00", name: "Lunch Sparring" });
  assert.equal(splitTimeAndName("No time here"), null);
  assert.equal(splitTimeAndName("13:00 PM Bad"), null);
});

test("parseMonthCalendar reads the real month grid", () => {
  const result = parseMonthCalendar(monthHtml);

  assert.equal(result.year, 2026);
  assert.equal(result.month, 8);
  assert.ok(result.occurrences.length > 10, "expected a full month of classes");

  const first = result.occurrences[0];
  assert.equal(first.sourceId, "D7292879-183F-46EE-8F82-9707566C6656");
  assert.equal(first.date, "2026-08-01");
  assert.equal(first.startTime, "09:00");
  assert.equal(first.name, "Tiger Tots (ages 4.5 & up)");
  assert.match(first.detailPath, /enrollment\.cfm\?appointmentId=D7292879/);

  // Every occurrence must carry a stable id and a parsed time.
  for (const occurrence of result.occurrences) {
    assert.match(occurrence.sourceId, /^[0-9A-F-]{36}$/i);
    assert.match(occurrence.startTime, /^\d{2}:\d{2}$/);
    assert.match(occurrence.date, /^2026-08-\d{2}$/);
  }

  // Ids are unique — duplicates would create duplicate class documents.
  const ids = new Set(result.occurrences.map((occurrence) => occurrence.sourceId));
  assert.equal(ids.size, result.occurrences.length);
});

test("parseMonthCalendar throws when the markup changes shape", () => {
  assert.throws(() => parseMonthCalendar("<html><body><h2>August 2026</h2></body></html>"), /Calendar grid not found/);
  assert.throws(() => parseMonthCalendar("<html><body>nothing</body></html>"), /calendar month/);
});

test("parseOccurrenceDetail pulls end time, location and description", () => {
  const detail = parseOccurrenceDetail(detailHtml);
  assert.equal(detail.name, "Tiger Tots (ages 4.5 & up)");
  assert.equal(detail.startTime, "09:00");
  assert.equal(detail.endTime, "09:30");
  assert.equal(detail.location, "DKFA Arlington Heights");
  assert.equal(detail.date, "2026-08-01");
  assert.match(detail.description ?? "", /Tiger Tots introduces young martial artists/);
});

test("time range and long date helpers", () => {
  assert.deepEqual(parseTimeRange("9:00 AM - 9:30 AM"), { startTime: "09:00", endTime: "09:30" });
  assert.deepEqual(parseTimeRange("6:25 PM – 7:20 PM"), { startTime: "18:25", endTime: "19:20" });
  assert.equal(parseTimeRange("9:00 AM"), null);
  assert.equal(parseLongDate("Saturday August 1, 2026"), "2026-08-01");
  assert.equal(parseLongDate("nope"), null);
  assert.equal(addMinutesToClockString("23:30", 60), "00:30");
  assert.equal(addMinutesToClockString("09:00", 45), "09:45");
});
