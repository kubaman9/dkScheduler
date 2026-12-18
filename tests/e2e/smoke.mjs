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

  const adminSession = await admin.login("owner@dk.test", "password123");
  check("admin session has admin role", adminSession?.user?.role === "admin", JSON.stringify(adminSession));

  console.log("\n[accounts]");
  res = await anon.json("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Walk In", email: "walkin@dk.test", password: "password123" }),
  });
  check("there is no public sign-up", res.status === 404 || res.status === 405, `got ${res.status}`);

  res = await admin.json("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({ name: "Sam Staff", email: "staff@dk.test", password: "password123" }),
  });
  check("admin adds an instructor", res.status === 201 && res.body.role === "staff", JSON.stringify(res.body));

  res = await admin.json("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({ name: "Dupe", email: "staff@dk.test", password: "password123" }),
  });
  check("duplicate email rejected", res.status === 409, `got ${res.status}`);

  res = await admin.json("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({ name: "Short", email: "short@dk.test", password: "123" }),
  });
  check("short password rejected with field details", res.status === 400 && Array.isArray(res.body.details), JSON.stringify(res.body));

  res = await admin.json("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({ name: "Old Role", email: "member@dk.test", password: "password123", role: "member" }),
  });
  check("the member role no longer exists", res.status === 400, `got ${res.status}`);

  const staffSession = await staff.login("staff@dk.test", "password123");
  check("instructor session has staff role", staffSession?.user?.role === "staff", JSON.stringify(staffSession));

  const users = await admin.json("/api/admin/users?limit=50");
  const staffUser = users.body.users.find((user) => user.email === "staff@dk.test");

  res = await staff.json("/api/admin/users");
  check("instructor blocked from admin API", res.status === 403, `got ${res.status}`);

  res = await anon.json("/api/classes");
  check("signed-out visitors cannot read the schedule", res.status === 401, `got ${res.status}`);

  const adminUser = users.body.users.find((user) => user.email === "owner@dk.test");
  res = await admin.json(`/api/admin/users/${adminUser._id}`, {
    method: "PATCH",
    body: JSON.stringify({ role: "staff" }),
  });
  check("last admin cannot demote themselves", res.status === 409, `got ${res.status} ${JSON.stringify(res.body)}`);

  console.log("\n[teaching + hours]");
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const staffId = staffUser._id;
  const upcomingClass = await admin.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({ name: "Forms", date: day(1), startTime: "17:00", endTime: "18:00" }),
  });
  check("admin adds a custom class", upcomingClass.status === 201, JSON.stringify(upcomingClass.body));
  const teachUrl = `/api/classes/${upcomingClass.body._id}/teach`;

  res = await anon.json(teachUrl, { method: "POST", body: "{}" });
  check("signed-out visitors cannot sign up to teach", res.status === 401, `got ${res.status}`);

  res = await staff.json(teachUrl, { method: "POST", body: "{}" });
  check("staff signs up to teach", res.status === 200 && res.body.teacher?.id === staffId, JSON.stringify(res.body));

  res = await staff.json(teachUrl, { method: "POST", body: JSON.stringify({ teacherId: adminUser._id }) });
  check("staff cannot assign someone else", res.status === 403, `got ${res.status}`);

  const pastClass = await admin.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({ name: "Sparring", date: day(-1), startTime: "10:00", endTime: "11:30", teacherId: staffId }),
  });
  check("admin adds a class with an instructor", pastClass.status === 201, JSON.stringify(pastClass.body));

  const range = `from=${day(-2)}&to=${day(2)}`;
  const sheet = await staff.json(`/api/timesheets?${range}`);
  const mine = sheet.body.rows?.[0];
  check("hours come from classes taught", mine?.taughtHours === 1.5 && mine?.scheduledHours === 1, JSON.stringify(sheet.body));

  res = await staff.json(`/api/timesheets?userId=${adminUser._id}`);
  check("staff cannot read another user's timesheet", res.status === 403, `got ${res.status}`);

  const csv = await admin.fetch(`/api/timesheets/export?${range}`);
  const csvText = await csv.text();
  check("CSV export lists classes taught", csv.status === 200 && csvText.includes("Sam Staff") && csvText.includes("taught"), csvText.slice(0, 200));

  res = await staff.json("/api/timesheets/export");
  check("staff cannot export everyone's timesheet", res.status === 403, `got ${res.status}`);

  res = await staff.json(teachUrl, { method: "DELETE" });
  check("staff drops a class", res.status === 200 && res.body.teacher === null, JSON.stringify(res.body));

  res = await admin.json(teachUrl, { method: "POST", body: JSON.stringify({ teacherId: staffId }) });
  check("admin assigns an instructor", res.status === 200 && res.body.teacher?.id === staffId, JSON.stringify(res.body));

  res = await admin.json(teachUrl, { method: "POST", body: JSON.stringify({ teacherId: adminUser._id, as: "extra" }) });
  check("admin adds a second instructor to the class", res.status === 200 && res.body.extra === true, JSON.stringify(res.body));

  res = await admin.json(`${teachUrl}?userId=${adminUser._id}`, { method: "DELETE" });
  check("admin takes the extra instructor off", res.status === 200 && res.body.removed === String(adminUser._id), JSON.stringify(res.body));

  console.log("\n[custom classes]");
  const tomorrow = day(1);
  res = await admin.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({ name: "Bad", date: tomorrow, startTime: "18:00", endTime: "17:00" }),
  });
  check("end-before-start rejected", res.status === 400, `got ${res.status}`);

  res = await staff.json("/api/classes", {
    method: "POST",
    body: JSON.stringify({ name: "Nope", date: tomorrow, startTime: "18:00", endTime: "19:00" }),
  });
  check("instructor cannot create a class", res.status === 403, `got ${res.status}`);

  const listed = await staff.json("/api/classes");
  const forms = listed.body.classes?.find((item) => item._id === upcomingClass.body._id);
  check("instructors see the schedule with hours", listed.status === 200 && forms?.hours === 1, JSON.stringify(listed.body).slice(0, 200));

  res = await admin.json(`/api/classes/${upcomingClass.body._id}`, { method: "PATCH", body: JSON.stringify({ cancelled: true }) });
  check("admin cancels a class", res.status === 200 && res.body.cancelled === true, JSON.stringify(res.body));

  res = await admin.json(`/api/classes/${upcomingClass.body._id}`, { method: "DELETE" });
  check("admin removes a class they added", res.status === 200 && res.body.deleted === true, JSON.stringify(res.body));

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
