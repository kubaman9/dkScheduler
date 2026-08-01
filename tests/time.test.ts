import test from "node:test";
import assert from "node:assert/strict";
import {
  addDaysToDateString,
  daysBetweenDateStrings,
  formatClockTime,
  localDateTimeToUtc,
  localDayOfWeek,
  toLocalDateString,
  toLocalTimeString,
} from "../src/lib/time.ts";
import { normalizeApiClass } from "../src/lib/zenplanner/api.ts";

const CHICAGO = "America/Chicago";

test("wall-clock times convert to the right UTC instant across DST", () => {
  // CDT (UTC-5) in August.
  assert.equal(localDateTimeToUtc("2026-08-03", "17:30", CHICAGO).toISOString(), "2026-08-03T22:30:00.000Z");
  // CST (UTC-6) in January.
  assert.equal(localDateTimeToUtc("2026-01-03", "17:30", CHICAGO).toISOString(), "2026-01-03T23:30:00.000Z");
  // The morning of the spring-forward transition (2026-03-08, 2am -> 3am).
  assert.equal(localDateTimeToUtc("2026-03-08", "01:30", CHICAGO).toISOString(), "2026-03-08T07:30:00.000Z");
  assert.equal(localDateTimeToUtc("2026-03-08", "03:30", CHICAGO).toISOString(), "2026-03-08T08:30:00.000Z");
});

test("round-tripping an instant through local strings", () => {
  const instant = new Date("2026-08-03T22:30:00.000Z");
  assert.equal(toLocalDateString(instant, CHICAGO), "2026-08-03");
  assert.equal(toLocalTimeString(instant, CHICAGO), "17:30");
  assert.equal(localDayOfWeek(instant, CHICAGO), 1); // Monday

  // Just after midnight UTC is still the previous day in Chicago.
  const lateNight = new Date("2026-08-04T02:00:00.000Z");
  assert.equal(toLocalDateString(lateNight, CHICAGO), "2026-08-03");
  assert.equal(toLocalTimeString(lateNight, CHICAGO), "21:00");
});

test("date string arithmetic crosses month and year boundaries", () => {
  assert.equal(addDaysToDateString("2026-08-31", 1), "2026-09-01");
  assert.equal(addDaysToDateString("2026-01-01", -1), "2025-12-31");
  assert.equal(daysBetweenDateStrings("2026-07-27", "2026-08-09"), 13);
  assert.equal(daysBetweenDateStrings("2026-08-09", "2026-07-27"), -13);
});

test("formatClockTime renders 12-hour labels", () => {
  assert.equal(formatClockTime("09:00"), "9:00 AM");
  assert.equal(formatClockTime("18:25"), "6:25 PM");
  assert.equal(formatClockTime("00:15"), "12:15 AM");
  assert.equal(formatClockTime("12:00"), "12:00 PM");
});

test("normalizeApiClass accepts the field-name variants partners use", () => {
  const fromCamel = normalizeApiClass(
    {
      id: "abc-123",
      name: "Kickboxing",
      startDateTime: "2026-08-03T22:30:00Z",
      endDateTime: "2026-08-03T23:30:00Z",
      staff: { name: "Master Kim" },
      location: { name: "Studio A" },
      capacity: 24,
    },
    CHICAGO,
  );

  assert.deepEqual(fromCamel, {
    sourceId: "abc-123",
    name: "Kickboxing",
    description: "",
    instructor: "Master Kim",
    location: "Studio A",
    date: "2026-08-03",
    startTime: "17:30",
    endTime: "18:30",
    capacity: 24,
    cancelled: false,
  });

  // Duration instead of an end time, flat strings instead of objects.
  const fromDuration = normalizeApiClass(
    { classId: "xyz", title: "Poomsae", start: "2026-08-03T22:30:00Z", durationMinutes: 40, instructor: "Ms. Lee" },
    CHICAGO,
  );
  assert.equal(fromDuration?.endTime, "18:10");
  assert.equal(fromDuration?.instructor, "Ms. Lee");
  assert.equal(fromDuration?.capacity, null);

  // No id or no start time -> unusable record.
  assert.equal(normalizeApiClass({ name: "Orphan" }, CHICAGO), null);
  assert.equal(normalizeApiClass({ id: "1", startDateTime: "not-a-date" }, CHICAGO), null);
});
