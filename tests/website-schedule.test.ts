import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseWeeklySchedule, sameClassName, to24h, withEndTimes } from "../src/lib/website/schedule.ts";

// Shaped like dkfitnessarts.com/schedule (Elementor markup, Dec 2026).
const html = readFileSync(new URL("./fixtures/dk-schedule.html", import.meta.url), "utf8");

test("to24h reads 12-hour labels", () => {
  assert.equal(to24h("4:30 PM"), "16:30");
  assert.equal(to24h("9:00 AM"), "09:00");
  assert.equal(to24h("12:15 PM"), "12:15");
  assert.equal(to24h("12:05 am"), "00:05");
  assert.equal(to24h("Sparring"), null);
});

test("parses every class on DK's weekly timetable", () => {
  const entries = parseWeeklySchedule(html);
  assert.equal(entries.length, 22);
  const perDay = [0, 1, 2, 3, 4, 5, 6].map((d) => entries.filter((e) => e.dayOfWeek === d).length);
  assert.deepEqual(perDay, [0, 3, 4, 3, 5, 3, 4]);
  assert.deepEqual(entries[0], { dayOfWeek: 1, startTime: "16:30", name: "Intermediate + Orange Belts" });
  assert.ok(entries.some((e) => e.dayOfWeek === 1 && e.startTime === "18:25" && e.name === "Advanced + Blue-Black Belts"));
  assert.ok(entries.some((e) => e.dayOfWeek === 5 && e.name === "Intermediate + Orange & Advanced Belts"));
  // A time split across tags ("<strong>9:40</strong> AM") still parses.
  assert.ok(entries.some((e) => e.dayOfWeek === 6 && e.startTime === "09:40" && e.name === "Mighty Kickers"));
  assert.ok(entries.some((e) => e.dayOfWeek === 6 && e.startTime === "11:15" && e.name === "Sparring"));
  // Nothing from the footer or scripts leaks in.
  assert.ok(!entries.some((e) => /parties|©/.test(e.name)));
});

test("returns nothing when the timetable is missing", () => {
  assert.deepEqual(parseWeeklySchedule("<html><body><p>Closed for the holidays</p></body></html>"), []);
});

test("end times never run into the next class", () => {
  const timed = withEndTimes(parseWeeklySchedule(html));
  const tots = timed.find((e) => e.dayOfWeek === 2 && e.name === "Tiger Tots")!;
  assert.equal(tots.endTime, "17:35");
  assert.equal(tots.capacity, 12);
  const monFirst = timed.find((e) => e.dayOfWeek === 1 && e.startTime === "16:30")!;
  assert.equal(monFirst.endTime, "17:20");
  const kickboxing = timed.find((e) => e.dayOfWeek === 2 && e.name === "Adult & Teen Kickboxing")!;
  assert.equal(kickboxing.endTime, "20:35");
  const thuBbc = timed.find((e) => e.dayOfWeek === 4 && e.name === "Black Belt Club")!;
  assert.ok(thuBbc.endTime <= "19:45");
});

test("loose name match lines website names up with the schedule", () => {
  assert.ok(sameClassName("Tiger Tots (ages 4.5-6)", "Tiger Tots"));
  assert.ok(sameClassName("Advanced + Blue-Black Belts", "Advanced + Blue–Black Belts"));
  assert.ok(!sameClassName("Sparring", "Poomsae (Forms)"));
});

test("the saved timetable matches the live page's class times", async () => {
  const { SAVED_TIMETABLE } = await import("../src/lib/website/saved-timetable.ts");
  const live = parseWeeklySchedule(html).map((e) => `${e.dayOfWeek} ${e.startTime}`).sort();
  const saved = SAVED_TIMETABLE.map((e) => `${e.dayOfWeek} ${e.startTime}`).sort();
  assert.deepEqual(saved, live);
});

test("falls back to the saved timetable when DK's site refuses", async () => {
  const { runWebsiteSync } = await import("../src/lib/website/sync.ts");
  const refused = (async () =>
    new Response("Forbidden", { status: 403, headers: { server: "cloudflare" } })) as unknown as typeof fetch;
  const result = await runWebsiteSync({ dryRun: true, fetchImpl: refused, now: new Date("2026-12-14T15:00:00Z") });
  assert.equal(result.status, "partial");
  assert.equal(result.timetable, "saved");
  assert.equal(result.weeklySlots, 22);
  assert.ok(result.classesFound > 0);
  assert.match(result.warnings[0], /403 \(server: cloudflare\)/);

  const strict = await runWebsiteSync({ dryRun: true, fetchImpl: refused, allowSaved: false });
  assert.equal(strict.status, "failed");
});
