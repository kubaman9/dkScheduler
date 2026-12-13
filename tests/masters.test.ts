import test from "node:test";
import assert from "node:assert/strict";
import { monthRange } from "../src/lib/masters.ts";

test("monthRange covers the gym's calendar month", () => {
  process.env.GYM_TIMEZONE ??= "America/Chicago";
  const now = new Date("2026-12-13T21:00:00Z");
  const range = monthRange(now);
  assert.equal(range.month, "2026-12");
  assert.equal(range.label, "December 2026");
  assert.ok(range.start < now && now < range.endExclusive);
  assert.equal(monthRange(now, -1).month, "2026-11");
  assert.equal(monthRange(new Date("2027-01-05T12:00:00Z"), -1).month, "2026-12");
  assert.equal(monthRange(now, 1).month, "2027-01");
});
