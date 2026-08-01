/**
 * Integration test for the sync upsert path, run against a real (in-memory)
 * MongoDB. Kept out of the default `npm test` run because it needs the
 * `mongodb-memory-server` dev dependency:
 *
 *   npm i -D mongodb-memory-server
 *   npm run test:sync
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";

const here = dirname(fileURLToPath(import.meta.url));
let mongo: MongoMemoryServer;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = `${mongo.getUri()}dkfa_sync_test`;
  process.env.GYM_TIMEZONE = "America/Chicago";
  process.env.DEFAULT_CLASS_CAPACITY = "20";
});

after(async () => {
  const { dbDisconnect } = await import("../../src/lib/mongodb.ts");
  await dbDisconnect();
  await mongo.stop();
});

test("upsertClasses creates, updates and respects admin overrides", async () => {
  const { upsertClasses } = await import("../../src/lib/zenplanner/sync.ts");
  const { ClassSession } = await import("../../src/lib/models/ClassSession.ts");
  const { parseMonthCalendar } = await import("../../src/lib/zenplanner/parse.ts");
  const { dbConnect } = await import("../../src/lib/mongodb.ts");
  await dbConnect();

  // Feed the parser's real output through the upsert, exactly as a sync would.
  const html = readFileSync(join(here, "../fixtures/calendar-month.html"), "utf8");
  const parsed = parseMonthCalendar(html);
  const normalized = parsed.occurrences.map((occurrence) => ({
    sourceId: occurrence.sourceId,
    name: occurrence.name,
    date: occurrence.date,
    startTime: occurrence.startTime,
    endTime: addHour(occurrence.startTime),
    capacity: null,
  }));

  const runOne = new Date("2026-07-25T12:00:00Z");
  const first = await upsertClasses(normalized, "zenplanner-scrape", runOne);
  assert.equal(first.created, normalized.length);
  assert.equal(first.updated, 0);

  const sample = await ClassSession.findOne({ sourceId: normalized[0].sourceId });
  assert.ok(sample);
  assert.equal(sample.maxCapacity, 20, "falls back to DEFAULT_CLASS_CAPACITY");
  assert.equal(sample.timezone, "America/Chicago");
  // 9:00 AM Chicago on 2026-08-01 (CDT) is 14:00 UTC.
  assert.equal(sample.startsAt.toISOString(), "2026-08-01T14:00:00.000Z");
  assert.equal(sample.dayOfWeek, 6, "2026-08-01 is a Saturday");

  // An admin pins the capacity and renames the class…
  sample.maxCapacity = 8;
  sample.capacityOverridden = true;
  sample.name = "Tiger Tots (admin renamed)";
  sample.detailsOverridden = true;
  await sample.save();

  // …and ZenPlanner reports a different capacity and name on the next run.
  const runTwo = new Date("2026-07-25T13:00:00Z");
  const changed = normalized.map((item, index) =>
    index === 0 ? { ...item, capacity: 30, name: "Tiger Tots (source name)" } : item,
  );
  const second = await upsertClasses(changed, "zenplanner-scrape", runTwo);
  assert.equal(second.created, 0, "re-running the sync must not duplicate classes");
  assert.equal(second.updated, 1, "only the changed class counts as updated");
  assert.equal(second.unchanged, normalized.length - 1);

  const afterSync = await ClassSession.findOne({ sourceId: normalized[0].sourceId });
  assert.equal(afterSync?.maxCapacity, 8, "admin capacity override survives a sync");
  assert.equal(afterSync?.sourceCapacity, 30, "but the source value is still recorded");
  assert.equal(afterSync?.name, "Tiger Tots (admin renamed)", "admin detail override survives a sync");

  // A time change from the source is always applied.
  const moved = normalized.map((item, index) => (index === 1 ? { ...item, startTime: "19:45", endTime: "20:45" } : item));
  await upsertClasses(moved, "zenplanner-scrape", new Date("2026-07-25T14:00:00Z"));
  const movedDoc = await ClassSession.findOne({ sourceId: normalized[1].sourceId });
  assert.equal(movedDoc?.startTime, "19:45");
  assert.equal(movedDoc?.endTime, "20:45");

  const total = await ClassSession.countDocuments();
  assert.equal(total, normalized.length, "three syncs, one row per occurrence");
});

function addHour(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${String((hour + 1) % 24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
