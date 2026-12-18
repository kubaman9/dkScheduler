import test from "node:test";
import assert from "node:assert/strict";
import { canAssist, canTeach, effectiveRoles, hasRole, withRole } from "../src/lib/roles.ts";
import { hoursUntil, insideWindow } from "../src/lib/rules.ts";
import { filterCoverage, statusFor, summarize, type CoverageItem } from "../src/lib/coverage.ts";
import { buildCoverageReport } from "../src/lib/reports.ts";

test("effective roles join the main role and extra roles without repeats or junk", () => {
  assert.deepEqual(effectiveRoles("staff", ["masters"]), ["staff", "masters"]);
  assert.deepEqual(effectiveRoles("admin", ["admin", "bogus"]), ["admin"]);
  assert.deepEqual(effectiveRoles("masters", null), ["masters"]);
  const both = effectiveRoles("staff", ["masters"]);
  assert.ok(canTeach(both) && canAssist(both) && !hasRole(both, "admin"));
  assert.ok(canTeach(["admin"]));
  assert.ok(!canTeach(["masters"]));
  assert.deepEqual(withRole("masters"), { $or: [{ role: { $in: ["masters"] } }, { roles: { $in: ["masters"] } }] });
});

test("drop windows: inside the window means no plain drop", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const in47h = new Date("2026-12-18T11:00:00Z");
  const in49h = new Date("2026-12-18T13:00:00Z");
  assert.equal(hoursUntil(in47h, now), 47);
  assert.ok(insideWindow(in47h, 48, now));
  assert.ok(!insideWindow(in49h, 48, now));
  assert.ok(insideWindow(in47h, 48, now) && !insideWindow(in47h, 24, now));
  // A class that already started is always inside the window.
  assert.ok(insideWindow(new Date("2026-12-16T11:00:00Z"), 0, now));
});

const item = (over: Partial<CoverageItem>): CoverageItem => {
  const base: CoverageItem = {
    _id: "x",
    name: "Sparring",
    date: "2026-12-16",
    startTime: "18:25",
    endTime: "19:25",
    startsAt: "2026-12-17T00:25:00Z",
    endsAt: "2026-12-17T01:25:00Z",
    hours: 1,
    coTeachers: [],
    ended: false,
    teacher: { id: "a", name: "Sam" },
    coverageRequest: null,
    assistants: [],
    assistantCapacity: 4,
    dropRequests: [],
    attendance: null,
    flags: [],
    status: "",
  };
  const merged = { ...base, ...over };
  merged.status = statusFor(merged);
  return merged;
};

test("coverage statuses follow the requirements doc's lifecycle", () => {
  assert.equal(item({}).status, "Confirmed");
  assert.equal(item({ flags: ["drop"] }).status, "Masters drop asked");
  assert.equal(item({ teacher: null, flags: ["open"] }).status, "Needs an instructor");
  assert.equal(item({ flags: ["cover"] }).status, "Coverage requested");
  assert.equal(item({ flags: ["cover", "urgent"] }).status, "Absence reported");
  assert.equal(item({ ended: true, flags: ["check"] }).status, "Needs attendance check");
  assert.equal(
    item({ ended: true, attendance: { teacher: "attended", actualMinutes: null, checkedAt: "", note: "" } }).status,
    "Completed",
  );
  assert.equal(
    item({ ended: true, flags: ["no-show"], attendance: { teacher: "no-show", actualMinutes: null, checkedAt: "", note: "" } })
      .status,
    "No-show",
  );
});

test("coverage filters: attention keeps only what needs an admin", () => {
  const items = [
    item({ _id: "1" }),
    item({ _id: "2", teacher: null, flags: ["open"] }),
    item({ _id: "3", flags: ["cover"] }),
    item({ _id: "4", flags: ["drop"], assistants: [{ id: "m", name: "Taylor", status: null }] }),
    item({ _id: "5", ended: true, flags: ["check"] }),
  ];
  assert.deepEqual(summarize(items), { open: 1, cover: 1, drop: 1, check: 1 });
  assert.deepEqual(
    filterCoverage(items, "attention", "all").map((i) => i._id),
    ["2", "3", "4", "5"],
  );
  assert.deepEqual(filterCoverage(items, "cover", "all").map((i) => i._id), ["3"]);
  assert.deepEqual(filterCoverage(items, "all", "assist").map((i) => i._id), ["4"]);
});

test("coverage report lists every class with its status", () => {
  const report = buildCoverageReport(
    [
      { date: "2026-12-15", startTime: "17:30", name: "White & Yellow Belts", teacher: "Sam", status: "Completed", assistants: 1, assistantCapacity: 4, flags: [], note: "" },
      { date: "2026-12-17", startTime: "18:25", name: "Sparring", teacher: "Sam", status: "Coverage requested", assistants: 0, assistantCapacity: 4, flags: ["cover"], note: "Family event" },
    ],
    { from: "2026-12-15", to: "2026-12-21" },
    new Date("2026-12-16T12:00:00Z"),
  );
  assert.equal(report.kind, "coverage");
  assert.equal(report.rows.length, 2);
  assert.deepEqual(report.rows[1], ["2026-12-17", "18:25", "Sparring", "Sam", "Coverage requested", "0/4", "Family event"]);
  assert.equal(report.summary.find((s) => s.label === "Cover requested")?.value, "1");
  assert.match(report.note, /1 of 2 classes are confirmed/);
});
