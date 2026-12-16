# DK Fitness Arts — Scheduling & Class Management

Timesheet web app for DK Fitness Arts instructors: **hours kept by the classes each instructor teaches**, **a class schedule synced from DK's timetable**, and an **admin dashboard**. Only instructors and admins have accounts.

Built with Next.js 15 (App Router) + TypeScript + Tailwind, NextAuth (credentials, JWT sessions), and MongoDB Atlas via Mongoose. Designed to deploy to Vercel, including the scheduled sync job.

---

## Contents

- [What it does](#what-it-does)
- [ZenPlanner data access — read this first](#zenplanner-data-access--read-this-first)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Creating the first admin](#creating-the-first-admin)
- [Running the sync locally](#running-the-sync-locally)
- [Deploying to Vercel](#deploying-to-vercel)
- [MongoDB Atlas setup](#mongodb-atlas-setup)
- [Testing](#testing)
- [Project structure](#project-structure)
- [API reference](#api-reference)
- [Data model](#data-model)
- [Decisions & open questions](#decisions--open-questions)

---

## What it does

**Roles.** `staff` (shown as Instructor: picks up classes, sees own hours), `masters` (Masters Club: signs up to assist classes, with a monthly requirement, 2 by default, that admins change on Admin > Masters; not paid by the hour) and `admin` (everything). There is no public sign-up: admins add accounts from Admin > People and share the starting password. The first admin comes from `/setup`.

**Teaching.** There is no time clock. Instructors sign up to teach classes on the Teach page (an atomic claim, so two people can't take the same class), and admins can assign or reassign anyone from the Teach page or the admin Classes page. Admins can also add custom classes, with or without an instructor.

**Hours.** Hours come from the classes each instructor is signed up to teach: classes that have ended count as taught, the rest as scheduled. Staff see their own pay periods; admins see everyone's and can export a payroll CSV (one line per class taught).

**Website sync.** Admin > Sync > "Sync from DK website" reads the weekly timetable on dkfitnessarts.com/schedule (allowed by its robots.txt) and adds this week's and next week's classes. It also runs with the daily cron. The site lists only start times, so end times and capacities come from per-program defaults. Classes already on the schedule at the same time are left alone. If the site refuses the request (it currently answers 403 to Vercel's servers), the sync uses a saved copy of the timetable (`src/lib/website/saved-timetable.ts`, read Dec 12, 2026) and says so in the run's warnings. It doesn't disguise itself to get past the refusal; ask the site's owner to allow it if you want live reads.

**Class schedule.** Class occurrences are synced from ZenPlanner (partner API when available, otherwise the public calendar — see below), keyed by ZenPlanner's appointment GUID so re-runs update rather than duplicate. Every run writes a `syncLogs` entry with counts, warnings and errors, and the admin UI shows them.

**Admin.** Assign or reassign instructors, add one-off classes, cancel or restore a class (cancelled classes never count toward hours), add instructor accounts, change roles, turn accounts off, payroll hours with CSV export, and manual sync with logs.

---

## ZenPlanner data access — read this first

The build brief asked for a scheduled scraper of `https://dkfitnessarts.sites.zenplanner.com/calendar.cfm`. **That URL is disallowed by the site's own `robots.txt`:**

```
User-agent: *
Disallow: /calendar.cfm
Disallow: /scheduler-calendar.cfm
Disallow: /registration.cfm
Disallow: /leaderboard-day.cfm
Disallow: /appointment.cfm
```

So the app treats scraping as a fallback that requires the gym's explicit authorisation, and prefers the supported integration:

1. **Daxko / ZenPlanner partner Class API (preferred).** Set `ZENPLANNER_API_BASE_URL` plus either `ZENPLANNER_API_TOKEN` or `ZENPLANNER_CLIENT_ID`/`ZENPLANNER_CLIENT_SECRET` and the sync uses the API and never touches the public site. Field names vary by partner contract — `normalizeApiClass()` in `src/lib/zenplanner/api.ts` is the single place to adapt, and it is unit-tested.
2. **Public-site scraper (fallback).** Runs only when `ZENPLANNER_SCRAPE_ENABLED=true`. The gym owns the site and its data and can authorise the sync; without that flag the job refuses to run and logs a `skipped` entry explaining why. When enabled it still fetches `robots.txt`, records a warning that the path is disallowed for anonymous crawlers, honours any `Crawl-delay`, issues requests strictly serially with a configurable delay, and caps how many detail pages it fetches per run.

**How the scrape works.** The month grid (`calendar.cfm?date=YYYY-MM-01&view=MONTH`) gives, per occurrence, the appointment GUID, date, start time and class name. Each occurrence's `enrollment.cfm?appointmentId=…` page (not disallowed) adds the end time, room/location and description. When detail fetching is off or budget-capped, the end time falls back to +60 minutes, capped by the next class on that day.

**This will break eventually.** ZenPlanner can change their markup at any time. That's why `tests/zenplanner-parse.test.ts` runs the parser against saved fixtures of the real pages, the parser throws loudly instead of silently returning zero classes, and every run is logged for admins to see.

---

## Local setup

Requires Node 22+ (the scripts use Node's built-in TypeScript stripping and test runner).

```bash
git clone https://github.com/kubaman9/dkScheduler.git
cd dkScheduler
npm install
cp .env.example .env.local     # then fill in MONGODB_URI and NEXTAUTH_SECRET
npm run dev                    # http://localhost:3000
```

Generate a session secret with:

```bash
openssl rand -base64 32
```

You need a MongoDB connection string — either an Atlas cluster (see below) or a local `mongodb://127.0.0.1:27017/dkfitnessarts`.

---

## Environment variables

Everything is documented in [`.env.example`](./.env.example). The ones you must set:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Atlas/Mongo connection string, database name included |
| `NEXTAUTH_SECRET` | Signs the JWT session cookie |
| `NEXTAUTH_URL` | Site URL (Vercel sets this for preview/production; set explicitly for a custom domain) |

Commonly set:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ADMIN_BOOTSTRAP_TOKEN` | — | Enables `/setup` to create the first admin. Remove once used. |
| `GYM_TIMEZONE` | `America/Chicago` | Interprets ZenPlanner wall-clock times, groups pay periods |
| `DEFAULT_CLASS_CAPACITY` | `20` | Capacity when neither ZenPlanner nor an admin sets one |
| `PAY_PERIOD_TYPE` | `biweekly` | `weekly` \| `biweekly` \| `semimonthly` |
| `PAY_PERIOD_ANCHOR` | `2024-01-01` | Any day that starts a pay period (weekly/biweekly) |
| `CRON_SECRET` | — | Vercel sends it as `Authorization: Bearer …` to the cron route |
| `ZENPLANNER_SCRAPE_ENABLED` | `false` | Site-owner authorisation for the fallback scraper |
| `ZENPLANNER_MONTHS_AHEAD` | `2` | How far ahead to sync |
| `ZENPLANNER_FETCH_DETAILS` | `true` | Fetch per-class detail pages for end time / room |
| `ZENPLANNER_REQUEST_DELAY_MS` | `750` | Minimum delay between requests |
| `ZENPLANNER_MAX_DETAIL_REQUESTS` | `150` | Per-run cap on detail-page fetches |

Never commit `.env.local` — it is git-ignored.

---

## Creating the first admin

Two ways, both safe to use once:

**CLI (recommended):**

```bash
npm run seed:admin -- --email you@example.com --name "Your Name" --password "a-strong-password"
```

Re-running promotes an existing account to admin and resets its password.

**Web:** set `ADMIN_BOOTSTRAP_TOKEN`, visit `/setup`, and fill in the form. The route refuses to run once any admin exists, compares the token in constant time, and disables itself afterwards. Clear the variable when you're done.

---

## Running the sync locally

```bash
# Uses the partner API if credentials are set, otherwise the scraper
# (which needs ZENPLANNER_SCRAPE_ENABLED=true).
npm run sync:classes
```

It prints the same JSON the cron route returns and writes a `syncLogs` document. You can also trigger it from the UI at **Admin → Sync → Run sync now**, or hit the cron route directly:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/sync-classes
```

(With no `CRON_SECRET` set, the cron route is open in development and closed in production.)

---

## Deploying to Vercel

1. **Import the repo** at [vercel.com/new](https://vercel.com/new). Framework preset: Next.js. Root directory: the repository root. No build-command overrides needed.
2. **Add environment variables** (Project → Settings → Environment Variables) for Production *and* Preview: `MONGODB_URI`, `NEXTAUTH_SECRET`, `CRON_SECRET`, `GYM_TIMEZONE`, `PAY_PERIOD_TYPE`, `PAY_PERIOD_ANCHOR`, plus either the `ZENPLANNER_*` API credentials or `ZENPLANNER_SCRAPE_ENABLED=true`. Set `NEXTAUTH_URL` only if you use a custom domain.
3. **Cron is already configured** in [`vercel.json`](./vercel.json):

   ```json
   { "crons": [{ "path": "/api/cron/sync-classes", "schedule": "0 * * * *" }] }
   ```

   Vercel calls it hourly with `Authorization: Bearer $CRON_SECRET`. Change the expression to `0 */2 * * *` (or similar) if you want it less often; the Hobby plan allows a limited number of cron invocations, and once a day is plenty if the gym's schedule is stable.
4. **Deploy**, then create the first admin (CLI against the same Atlas cluster, or `/setup` with `ADMIN_BOOTSTRAP_TOKEN`).
5. **Run a sync** from Admin → Sync and confirm classes appear on Admin → Classes.

Notes: sessions are JWT-based, so no session store is needed on serverless. The Mongo connection is cached on `globalThis` so warm lambdas reuse a pool. The sync route sets `maxDuration = 300`; on Hobby, function duration is capped lower — if a scrape times out, lower `ZENPLANNER_MAX_DETAIL_REQUESTS` or set `ZENPLANNER_FETCH_DETAILS=false`.

---

## MongoDB Atlas setup

1. Create a free M0 cluster.
2. **Database Access** → add a user with *Read and write to any database*.
3. **Network Access** → Vercel functions have no fixed egress IPs on Hobby/Pro, so allow `0.0.0.0/0` and rely on credentials + TLS, or use Atlas's Vercel integration / private networking on higher tiers.
4. Copy the connection string into `MONGODB_URI` and append the database name, e.g. `…mongodb.net/dkfitnessarts?retryWrites=true&w=majority`.

Indexes (unique `users.email`, unique `classes.sourceId`, and the class query indexes) are declared on the schemas and created automatically on first use.

---

## Testing

```bash
npm test        # unit tests: parsers, robots.txt, timezone math, pay periods, CSV
npm run lint
npm run typecheck
npm run build
```

Two integration suites need an ephemeral MongoDB (`npm i -D mongodb-memory-server` first):

```bash
npm run test:sync   # upsert behaviour: no duplicates, admin overrides survive a re-sync
npm run build && npm run test:e2e   # drives the real HTTP API end to end
```

`npm run test:e2e` boots the production server against an in-memory database and exercises bootstrap and role guards, teaching sign-ups and admin assignment, hours built from classes taught, CSV export permissions, admin-created accounts (no public sign-up), custom classes, cancel and remove, and the sync's robots.txt refusal.

---

## Project structure

```
src/
  app/
    (pages)            landing, login, setup, dashboard, teach, timesheet,
                       dashboard, timesheet
    admin/             overview, classes, users (instructors),
                       timesheets, sync
    api/               auth, bootstrap-admin, timesheets, classes (+ teach),
                       admin/*, cron/sync-classes
  components/          NavBar, TeachBoard, NewClassForm, ClassBrowser, TimesheetView
  lib/
    api.ts             route helpers: auth guards, validation, error shaping
    auth.ts            NextAuth options (credentials + JWT role claim)
    mongodb.ts         cached serverless connection
    time.ts            timezone conversions (Intl-based, no deps)
    timesheets.ts      pay periods, shift pairing, CSV
    validation.ts      zod schemas for every route
    models/            User, ClassSession (with teacherId), SyncLog
    zenplanner/        api.ts, scraper.ts, parse.ts, robots.ts, sync.ts
  middleware.ts        edge role gate (redirects pages, JSON-errors API routes)
scripts/               seed-admin.ts, run-sync.ts
tests/                 unit tests + fixtures + e2e/
```

---

## API reference

| Method & path | Who | Notes |
| --- | --- | --- |
| `GET/POST /api/admin/users` | admin | List; add an instructor, Masters Club member or admin |
| `GET/POST /api/bootstrap-admin` | token | First admin only |
| `GET /api/classes` | anyone signed in | Schedule with who teaches, who assists and each class's hours |
| `POST /api/classes` | admin | Manual one-off class |
| `GET/PATCH/DELETE /api/classes/:id` | staff / admin | Edit details, Masters spots (`assistantCapacity`), cancel. Nothing is hard-deleted; DELETE cancels |
| `POST/DELETE /api/classes/:id/teach` | staff/admin | Sign up to teach / drop; admins pass `teacherId` to assign. Inside the instructor drop window (48 h) instructors get 409 and ask for cover instead |
| `POST /api/classes/:id/coverage` | staff/admin | `action`: `request` (with `reason`, `urgent`), `withdraw`, `accept` (another instructor covers), `approve-drop` (admin releases the class) |
| `POST/DELETE/PATCH /api/classes/:id/assist` | masters/admin | Assist / stop assisting; admins pass `userId`. Inside the Masters drop window a drop becomes a request; admins PATCH `{userId, decision: approve\|deny}` |
| `PUT /api/admin/classes/:id/attendance` | admin | After a class starts: instructor `attended\|no-show\|excused`, actual minutes, each assistant's status, note |
| `GET /api/admin/coverage?from&to&type&status&person` | admin | Teaching and Masters slots in one list with what needs an admin |
| `GET /api/admin/history?kind&person&before` | admin | Audit log, newest first |
| `GET /api/masters?offset=` | masters/admin | Assists this month vs the requirement (members see only themselves) |
| `GET/PATCH /api/admin/settings` | admin | Scheduling rules: `instructorDropHours`, `mastersDropHours`, `mastersMonthlyAssists`, `mastersMonthlyMax`, `assistantsPerClass`; response lists which are still `proposed` |
| `GET /api/instructors` | staff/admin | Active instructors for assign menus |
| `POST /api/admin/sync/website` | admin | Sync from DK's website (`{"dryRun": true}` previews) |
| `GET /api/timesheets` | staff/admin | Shifts + totals for a pay period |
| `GET /api/timesheets/export` | admin | Payroll CSV |
| `GET /api/admin/reports?type=hours\|classes\|masters\|coverage&preset=pay\|lastpay\|month\|lastmonth\|custom[&from&to][&format=csv]` | admin | Reports as JSON or CSV (custom ranges up to 366 days) |
| `GET/PATCH /api/admin/users…` | admin | Roles, deactivation |
| `GET/POST /api/admin/sync` | admin | Config + logs / run now |
| `GET /api/cron/sync-classes` | cron secret | Vercel cron entry point |

Every route validates its input with zod and returns `{ error, details? }` JSON on failure.

---

## Data model

| Collection | Fields |
| --- | --- |
| `users` | `name, email (unique), passwordHash, role, roles[] (extra roles on the same login), phone, active, timestamps` |
| `classsessions` | `sourceId (unique), source, name, description, instructor, teacherId, assistantIds[], location, startsAt/endsAt, date, startTime, endTime, dayOfWeek, timezone, maxCapacity, sourceCapacity, capacityOverridden, detailsOverridden, waitlistEnabled, cancelled, assistantCapacity, coverageRequest, dropRequests[], attendance, lastSeenAt, lastSyncedAt, sourceUrl` |
| `auditlogs` | `at, actorId, actorName, action, classId, classLabel, targetUserId, targetName, before, after, reason` |
| `settings` | `key (unique), value` (holds the scheduling rules) |
| `synclogs` | `ranAt, finishedAt, durationMs, strategy, trigger, triggeredBy, status, classesFound/Created/Updated/Unchanged, requestCount, warnings[], error` |

---

## Decisions & open questions

The brief left three questions open. Here's how the code answers them, and what still needs the gym's input:

**Can the gym get ZenPlanner/Daxko API credentials?** Unknown — worth asking Daxko support, since it would replace the scraper entirely. The API client is written and wired in; adding credentials switches the sync over with no code change. **This is the one thing that still needs a human at the gym to chase.**

**Why no time clock?** DK pays instructors for the classes they teach, so hours come straight from the classes they sign up for. That removes forgotten punches and edits. If the gym later wants prep time paid, add a per-class buffer in `summarizeTeaching`.

**Do synced classes overwrite admin edits?** No. Once an admin edits a class's name or details it's flagged `detailsOverridden` and no future sync touches it. Capacity fields are still stored from the sync but aren't used now that members don't book.

Out of scope for v1, as specified: payments/billing, native mobile apps, and SMS/email notifications.
