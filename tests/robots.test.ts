import test from "node:test";
import assert from "node:assert/strict";
import { isPathAllowed, parseRobotsTxt } from "../src/lib/zenplanner/robots.ts";

/** The rules the gym's ZenPlanner site actually serves today. */
const LIVE_ROBOTS = `User-agent: *
Disallow: /calendar.cfm
Disallow: /scheduler-calendar.cfm
Disallow: /registration.cfm
Disallow: /leaderboard-day.cfm
Disallow: /appointment.cfm
`;

test("the live ZenPlanner robots.txt disallows the calendar", () => {
  const rules = parseRobotsTxt(LIVE_ROBOTS, "DKFitnessArtsSync/1.0");
  assert.deepEqual(rules.disallow.includes("/calendar.cfm"), true);
  assert.equal(isPathAllowed(rules, "/calendar.cfm"), false);
  assert.equal(isPathAllowed(rules, "/calendar.cfm?date=2026-08-01"), false);
  // Detail pages are not covered by the disallow list.
  assert.equal(isPathAllowed(rules, "/enrollment.cfm?appointmentId=X"), true);
});

test("a named user-agent group beats the wildcard group", () => {
  const rules = parseRobotsTxt(
    `User-agent: *
Disallow: /

User-agent: DKFitnessArtsSync
Allow: /calendar.cfm
Disallow: /admin
Crawl-delay: 5
`,
    "DKFitnessArtsSync/1.0",
  );

  assert.equal(rules.crawlDelaySeconds, 5);
  assert.equal(isPathAllowed(rules, "/calendar.cfm"), true);
  assert.equal(isPathAllowed(rules, "/admin/panel"), false);
});

test("longest match wins, allow breaks ties", () => {
  const rules = parseRobotsTxt(
    `User-agent: *
Disallow: /calendar
Allow: /calendar.cfm
`,
    "anything",
  );
  assert.equal(isPathAllowed(rules, "/calendar.cfm"), true);
  assert.equal(isPathAllowed(rules, "/calendar/other"), false);
});

test("wildcards and end anchors", () => {
  const rules = parseRobotsTxt(
    `User-agent: *
Disallow: /*.pdf$
Disallow: /private/*/secret
`,
    "anything",
  );
  assert.equal(isPathAllowed(rules, "/docs/file.pdf"), false);
  assert.equal(isPathAllowed(rules, "/docs/file.pdf.html"), true);
  assert.equal(isPathAllowed(rules, "/private/a/secret"), false);
  assert.equal(isPathAllowed(rules, "/private/a/public"), true);
});

test("an empty Disallow means everything is allowed", () => {
  const rules = parseRobotsTxt("User-agent: *\nDisallow:\n", "anything");
  assert.equal(isPathAllowed(rules, "/calendar.cfm"), true);
});
