/**
 * End-to-end smoke test: boots the built Next app against an in-memory
 * MongoDB and drives the real HTTP API the way the browser would.
 */
import { MongoMemoryServer } from "mongodb-memory-server";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const APP_DIR = process.cwd();
const PORT = 3111;
const BASE = `http://127.0.0.1:${PORT}`;

let failures = 0;
function check(name, condition, extra = "") {
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

class Client {
  constructor() {
    this.cookies = new Map();
  }
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  absorb(response) {
    const raw = response.headers.getSetCookie?.() ?? [];
    for (const cookie of raw) {
      const [pair] = cookie.split(";");
      const index = pair.indexOf("=");
      this.cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
  }
  async fetch(path, init = {}) {
    const response = await fetch(`${BASE}${path}`, {
      ...init,
      redirect: "manual",
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(this.cookies.size ? { cookie: this.header() } : {}),
        ...(init.headers ?? {}),
      },
    });
    this.absorb(response);
    return response;
  }
  async json(path, init) {
    const response = await this.fetch(path, init);
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, body };
  }
  async login(email, password) {
    const csrf = await this.json("/api/auth/csrf");
    const response = await this.fetch("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email, password, csrfToken: csrf.body.csrfToken, json: "true" }).toString(),
    });
    await response.text();
    const session = await this.json("/api/auth/session");
    return session.body;
  }
}

async function main() {
  console.log("Starting in-memory MongoDB…");
  const mongo = await MongoMemoryServer.create();
  const uri = `${mongo.getUri()}dkfa_smoke`;

  console.log("Starting Next server…");
  const server = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
    detached: true,
    cwd: APP_DIR,
    env: {
      ...process.env,
      MONGODB_URI: uri,
      NEXTAUTH_SECRET: "smoke-test-secret-value-0123456789",
      NEXTAUTH_URL: BASE,
      ADMIN_BOOTSTRAP_TOKEN: "bootstrap-token",
      GYM_TIMEZONE: "America/Chicago",
      DEFAULT_CLASS_CAPACITY: "20",
      PAY_PERIOD_TYPE: "biweekly",
      PAY_PERIOD_ANCHOR: "2024-01-01",
      ZENPLANNER_SCRAPE_ENABLED: "false",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => process.env.VERBOSE && process.stdout.write(`[next] ${chunk}`));
  server.stderr.on("data", (chunk) => process.stdout.write(`[next!] ${chunk}`));

  for (let i = 0; i < 60; i += 1) {
    try {
      const probe = await fetch(`${BASE}/api/bootstrap-admin`);
      if (probe.ok) break;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }

  try {
    await run();
  } finally {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {
      server.kill("SIGKILL");
    }
    await mongo.stop();
  }

  console.log(failures === 0 ? "\nALL SMOKE CHECKS PASSED" : `\n${failures} SMOKE CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

async function run() {
  const admin = new Client();
  const staff = new Client();
  const m1 = new Client();
  const m2 = new Client();
  const m3 = new Client();
  const anon = new Client();

  console.log("\n[auth + bootstrap]");
  let res = await admin.json("/api/bootstrap-admin");
  check("bootstrap available before any admin exists", res.body.available === true, JSON.stringify(res.body));

  res = await admin.json("/api/bootstrap-admin", {
    method: "POST",
    body: JSON.stringify({ name: "Gym Owner", email: "owner@dk.test", password: "password123", token: "wrong" }),
  });
  check("wrong bootstrap token rejected", res.status === 403, `got ${res.status}`);

  res = await admin.json("/api/bootstrap-admin", {
    method: "POST",
    body: JSON.stringify({
      name: "Gym Owner",
      email: "owner@dk.test",
      password: "password123",
      token: "bootstrap-token",
    }),
  });
  check("first admin created", res.status === 201 && res.body.role === "admin", JSON.stringify(res.body));

  res = await admin.json("/api/bootstrap-admin", {
    method: "POST",
    body: JSON.stringify({
      name: "Second",
      email: "second@dk.test",
      password: "password123",
      token: "bootstrap-token",
    }),
  });
  check("bootstrap closes once an admin exists", res.status === 409, `got ${res.status}`);

  for (const [client, name, email] of [
    [staff, "Sam Staff", "staff@dk.test"],
    [m1, "Mia Member", "m1@dk.test"],
    [m2, "Max Member", "m2@dk.test"],
    [m3, "Moe Member", "m3@dk.test"],
  ]) {
    const created = await client.json("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password: "password123" }),
    });
    check(`registered ${email} as member`, created.status === 201 && created.body.role === "member", JSON.stringify(created.body));
  }

  res = await m1.json("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Dupe", email: "m1@dk.test", password: "password123" }),
  });
  check("duplicate email rejected", res.status === 409, `got ${res.status}`);

  res = await m1.json("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Short", email: "short@dk.test", password: "123" }),
  });
  check("short password rejected with field details", res.status === 400 && Array.isArray(res.body.details), JSON.stringify(res.body));

  const adminSession = await admin.login("owner@dk.test", "password123");
  check("admin session has admin role", adminSession?.user?.role === "admin", JSON.stringify(adminSession));

  await m1.login("m1@dk.test", "password123");
  await m2.login("m2@dk.test", "password123");
  await m3.login("m3@dk.test", "password123");

  console.log("\n[roles]");
  const users = await admin.json("/api/admin/users?limit=50");
  const staffUser = users.body.users.find((user) => user.email === "staff@dk.test");
  res = await admin.json(`/api/admin/users/${staffUser._id}`, {
    method: "PATCH",
    body: JSON.stringify({ role: "staff" }),
  });
  check("admin promotes a member to staff", res.status === 200 && res.body.role === "staff", JSON.stringify(res.body));

  const staffSession = await staff.login("staff@dk.test", "password123");
  check("staff session picks up new role", staffSession?.user?.role === "staff", JSON.stringify(staffSession));

  res = await m1.json("/api/admin/users");
  check("member blocked from admin API", res.status === 403 || res.status === 401, `got ${res.status}`);

  const adminUser = users.body.users.find((user) => user.email === "owner@dk.test");
  res = await admin.json(`/api/admin/users/${adminUser._id}`, {
    method: "PATCH",
    body: JSON.stringify({ role: "member" }),
  });
  check("last admin cannot demote themselves", res.status === 409, `got ${res.status} ${JSON.stringify(res.body)}`);

  console.log("\n[clock in / out]");
  res = await m1.json("/api/punches", { method: "POST", body: JSON.stringify({ type: "in" }) });
  check("member cannot clock in", res.status === 403, `got ${res.status}`);

  res = await staff.json("/api/punches", { method: "POST", body: JSON.stringify({ type: "out" }) });
  check("clock out with no open shift rejected", res.status === 409, `got ${res.status}`);

  res = await staff.json("/api/punches", { method: "POST", body: JSON.stringify({ type: "in", location: "Front desk" }) });
  check("staff clocks in", res.status === 201 && res.body.openShift === true, JSON.stringify(res.body));

  res = await staff.json("/api/punches", { method: "POST", body: JSON.stringify({ type: "in" }) });
  check("double clock-in blocked", res.status === 409, `got ${res.status}`);

  res = await staff.json("/api/punches/status");
  check("status reports an open shift", res.body.openShift === true, JSON.stringify(res.body));

  res = await staff.json("/api/punches", { method: "POST", body: JSON.stringify({ type: "out" }) });
  check("staff clocks out", res.status === 201 && res.body.openShift === false, JSON.stringify(res.body));

  const sheet = await staff.json("/api/timesheets");
  check("timesheet shows one shift", sheet.body.rows?.[0]?.shifts?.length === 1, JSON.stringify(sheet.body));

  res = await staff.json(`/api/timesheets?userId=${adminUser._id}`);
  check("staff cannot read another user's timesheet", res.status === 403, `got ${res.status}`);

  // Admin backdates the clock-in so the shift has real duration, then checks the audit trail.
  const punches = await admin.json("/api/punches?offset=0");
  const clockIn = punches.body.punches.find((punch) => punch.type === "in");
  const backdated = new Date(new Date(clockIn.timestamp).getTime() - 3 * 3600 * 1000).toISOString();
  res = await admin.json(`/api/punches/${clockIn._id}`, {
    method: "PATCH",
    body: JSON.stringify({ timestamp: backdated, reason: "forgot to clock in" }),
  });
  check("admin edits a punch", res.status === 200 && res.body.edits.length === 1, JSON.stringify(res.body));
  check("original timestamp preserved", res.body.originalTimestamp === clockIn.timestamp, JSON.stringify(res.body));
  check("audit records who and why", res.body.edits[0].reason === "forgot to clock in", JSON.stringify(res.body.edits));

  const sheet2 = await admin.json("/api/timesheets");
  const staffRow = sheet2.body.rows.find((row) => row.userEmail === "staff@dk.test");
  check("edited shift is ~3h", staffRow.totalHours >= 2.9 && staffRow.totalHours <= 3.1, JSON.stringify(staffRow));
  check("edited shift flagged in the UI payload", staffRow.shifts[0].edited === true, JSON.stringify(staffRow.shifts[0]));

  const csv = await admin.fetch("/api/timesheets/export");
  const csvText = await csv.text();
  check("CSV export returns a payroll file", csv.status === 200 && csvText.includes("Sam Staff"), csvText.slice(0, 120));

  res = await staff.json("/api/timesheets/export");
  check("staff cannot export everyone's timesheet", res.status === 403, `got ${res.status}`);

  console.log("\n[classes + signups]");
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const created = await admin.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({
      name: "Sparring",
      date: tomorrow,
      startTime: "18:00",
      endTime: "19:00",
      maxCapacity: 2,
      location: "Studio A",
    }),
  });
  check("admin creates a class", created.status === 201, JSON.stringify(created.body));
  const classId = created.body._id;

  res = await admin.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({ name: "Bad", date: tomorrow, startTime: "18:00", endTime: "17:00", maxCapacity: 5 }),
  });
  check("end-before-start rejected", res.status === 400, `got ${res.status}`);

  res = await m1.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({ name: "Nope", date: tomorrow, startTime: "18:00", endTime: "19:00", maxCapacity: 5 }),
  });
  check("member cannot create a class", res.status === 403, `got ${res.status}`);

  const listed = await anon.json("/api/classes");
  check("schedule is publicly browsable", listed.status === 200 && listed.body.classes.length === 1, JSON.stringify(listed.body).slice(0, 200));

  res = await m1.json("/api/signups", { method: "POST", body: JSON.stringify({ classId }) });
  check("member 1 books", res.status === 201 && res.body.status === "booked", JSON.stringify(res.body));

  res = await m1.json("/api/signups", { method: "POST", body: JSON.stringify({ classId }) });
  check("double booking rejected", res.status === 409, `got ${res.status}`);

  res = await m2.json("/api/signups", { method: "POST", body: JSON.stringify({ classId }) });
  check("member 2 takes the last spot", res.body.status === "booked", JSON.stringify(res.body));

  res = await m3.json("/api/signups", { method: "POST", body: JSON.stringify({ classId }) });
  const m3Signup = res.body.signupId;
  check("member 3 waitlisted at #1", res.body.status === "waitlisted" && res.body.position === 1, JSON.stringify(res.body));

  const full = await m3.json("/api/classes");
  const fullClass = full.body.classes[0];
  check("class reports full with counts", fullClass.full === true && fullClass.booked === 2 && fullClass.waitlisted === 1, JSON.stringify(fullClass));

  res = await m1.json("/api/signups", { method: "POST", body: JSON.stringify({ classId, overrideCapacity: true }) });
  check("member cannot override capacity", res.status === 403, `got ${res.status}`);

  // Member 1 cancels -> member 3 should be promoted off the waitlist.
  const mine = await m1.json("/api/signups");
  const m1Signup = mine.body.signups[0].signupId;
  res = await m1.json(`/api/signups/${m1Signup}`, { method: "DELETE" });
  check("cancelling promotes the next waitlisted member", res.body.promotedFromWaitlist === 1, JSON.stringify(res.body));

  const afterPromotion = await m3.json("/api/signups");
  check("member 3 is now booked", afterPromotion.body.signups[0]?.status === "booked", JSON.stringify(afterPromotion.body));

  res = await m2.json(`/api/signups/${m3Signup}`, { method: "DELETE" });
  check("members cannot cancel someone else's spot", res.status === 403, `got ${res.status}`);

  console.log("\n[admin roster + capacity]");
  const roster = await admin.json(`/api/classes/${classId}/roster`);
  check("roster lists booked members", roster.body.roster.length === 2, JSON.stringify(roster.body.roster));

  res = await staff.json(`/api/classes/${classId}/roster`);
  check("staff cannot read a roster", res.status === 403, `got ${res.status}`);

  const m1Id = users.body.users.find((user) => user.email === "m1@dk.test")._id;
  res = await admin.json("/api/signups", {
    method: "POST",
    body: JSON.stringify({ classId, userId: m1Id, overrideCapacity: true }),
  });
  check("admin seats a member over capacity", res.status === 201 && res.body.status === "booked", JSON.stringify(res.body));

  res = await admin.json(`/api/classes/${classId}`, { method: "PATCH", body: JSON.stringify({ maxCapacity: 5 }) });
  check("capacity change marks an override", res.status === 200 && res.body.maxCapacity === 5, JSON.stringify(res.body));

  const afterCapacity = await admin.json(`/api/classes/${classId}/roster`);
  check("capacity override recorded on the class", afterCapacity.body.class.capacityOverridden === true, JSON.stringify(afterCapacity.body.class));

  console.log("\n[sync]");
  const syncInfo = await admin.json("/api/admin/sync");
  check("sync config visible to admin", syncInfo.status === 200 && syncInfo.body.config.scrapeEnabled === false, JSON.stringify(syncInfo.body.config));

  const syncRun = await admin.json("/api/admin/sync", { method: "POST" });
  check("sync skips politely when not authorised", syncRun.body.status === "skipped", JSON.stringify(syncRun.body));
  check("skip reason mentions robots.txt", /robots\.txt/.test(syncRun.body.error ?? ""), syncRun.body.error);

  const logs = await admin.json("/api/admin/sync");
  check("skipped run is logged for the admin", logs.body.logs[0]?.status === "skipped", JSON.stringify(logs.body.logs[0]));

  res = await anon.json("/api/cron/sync-classes");
  check("cron route rejects unauthenticated calls in production", res.status === 401, `got ${res.status}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
