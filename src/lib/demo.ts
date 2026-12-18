import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { dbConnect } from "./mongodb";
import { env } from "./env";
import { ClassSession } from "./models/ClassSession";
import { AuditLog } from "./models/AuditLog";
import { audit } from "./audit";
import { User } from "./models/User";
import { addDaysToDateString, localDateTimeToUtc, localDayOfWeek, toLocalDateString } from "./time";
import { monthRange } from "./masters";

/**
 * Demo data for the public live demo. Everything here is made up: fake people,
 * fake emails on the reserved `.example` domain and a sample weekly timetable.
 * Every demo record is tagged (`sourceId` starting with `demo-`, emails ending
 * in `@demo.example`) so a reset only ever touches demo data.
 */

export const DEMO_PASSWORD = "demo1234";
export const DEMO_EMAIL_DOMAIN = "demo.example";

export const DEMO_ACCOUNTS = [
  { role: "admin", name: "Dana Kim", email: `admin@${DEMO_EMAIL_DOMAIN}` },
  { role: "staff", name: "Sam Rivera", email: `staff@${DEMO_EMAIL_DOMAIN}` },
  { role: "staff", name: "Chris Park", email: `staff2@${DEMO_EMAIL_DOMAIN}` },
  // Jordan teaches kickboxing and is also in the Masters Club: one login, two roles.
  { role: "staff", name: "Jordan Lee", email: `staff3@${DEMO_EMAIL_DOMAIN}`, roles: ["masters"] },
  { role: "masters", name: "Alex Novak", email: `masters@${DEMO_EMAIL_DOMAIN}` },
  { role: "masters", name: "Taylor Brooks", email: `masters2@${DEMO_EMAIL_DOMAIN}` },
  { role: "masters", name: "Morgan Diaz", email: `masters3@${DEMO_EMAIL_DOMAIN}` },
] as const;

type Template = {
  name: string;
  days: number[]; // 0 = Sunday
  start: string;
  end: string;
  capacity: number;
  instructor: string;
  location: string;
  description: string;
};

/**
 * DK Fitness Arts' regular weekly timetable, as published on the gym's own
 * schedule page (dkfitnessarts.com/schedule, checked Dec 2026). Start times
 * are theirs; end times, capacities and instructors are demo stand-ins.
 */
const TIMETABLE: Template[] = [
  { name: "Tiger Tots (ages 4.5-6)", days: [2], start: "17:05", end: "17:35", capacity: 12, instructor: "Chris Park", location: "Main floor", description: "Focus, confidence, coordination and listening skills for our youngest students." },
  { name: "Tiger Tots (ages 4.5-6)", days: [4], start: "17:25", end: "17:55", capacity: 12, instructor: "Chris Park", location: "Main floor", description: "Focus, confidence, coordination and listening skills for our youngest students." },
  { name: "Tiger Tots (ages 4.5-6)", days: [6], start: "09:00", end: "09:30", capacity: 12, instructor: "Chris Park", location: "Main floor", description: "Focus, confidence, coordination and listening skills for our youngest students." },
  { name: "Mighty Kickers (ages 6-8)", days: [2], start: "17:45", end: "18:20", capacity: 15, instructor: "Chris Park", location: "Main floor", description: "Confidence, discipline and strong fundamentals before the belt program." },
  { name: "Mighty Kickers (ages 6-8)", days: [4], start: "18:05", end: "18:40", capacity: 15, instructor: "Chris Park", location: "Main floor", description: "Confidence, discipline and strong fundamentals before the belt program." },
  { name: "Mighty Kickers (ages 6-8)", days: [6], start: "09:40", end: "10:15", capacity: 15, instructor: "Chris Park", location: "Main floor", description: "Confidence, discipline and strong fundamentals before the belt program." },
  { name: "White & Yellow Belts", days: [1], start: "17:30", end: "18:20", capacity: 20, instructor: "Sam Rivera", location: "Main floor", description: "Traditional Taekwondo for beginning ranks." },
  { name: "White & Yellow Belts", days: [3, 4], start: "16:30", end: "17:20", capacity: 20, instructor: "Sam Rivera", location: "Main floor", description: "Traditional Taekwondo for beginning ranks." },
  { name: "White & Yellow Belts", days: [5], start: "17:20", end: "18:10", capacity: 20, instructor: "Sam Rivera", location: "Main floor", description: "Traditional Taekwondo for beginning ranks." },
  { name: "Intermediate + Orange Belts", days: [1], start: "16:30", end: "17:20", capacity: 20, instructor: "Sam Rivera", location: "Main floor", description: "Forms, kicks and sparring drills for intermediate ranks." },
  { name: "Intermediate + Orange Belts", days: [3], start: "17:25", end: "18:15", capacity: 20, instructor: "Sam Rivera", location: "Main floor", description: "Forms, kicks and sparring drills for intermediate ranks." },
  { name: "Intermediate + Orange & Advanced Belts", days: [5], start: "18:15", end: "19:05", capacity: 20, instructor: "Dana Kim", location: "Main floor", description: "Combined class for intermediate and advanced ranks." },
  { name: "Advanced + Blue-Black Belts", days: [1, 3], start: "18:25", end: "19:20", capacity: 20, instructor: "Dana Kim", location: "Main floor", description: "Advanced curriculum for blue through black belts." },
  { name: "Sparring", days: [2], start: "18:25", end: "19:25", capacity: 16, instructor: "Sam Rivera", location: "Main floor", description: "Controlled sparring for yellow belts and up, ages 7 and up. Gear required." },
  { name: "Sparring", days: [6], start: "11:15", end: "12:15", capacity: 16, instructor: "Sam Rivera", location: "Main floor", description: "Controlled sparring for yellow belts and up, ages 7 and up. Gear required." },
  { name: "Adult & Teen Kickboxing", days: [2], start: "19:35", end: "20:35", capacity: 15, instructor: "Jordan Lee", location: "Main floor", description: "High-energy striking and conditioning for ages 13 and up." },
  { name: "Adult & Teen Kickboxing", days: [5], start: "19:15", end: "20:15", capacity: 15, instructor: "Jordan Lee", location: "Main floor", description: "High-energy striking and conditioning for ages 13 and up." },
  { name: "Black Belt Club", days: [4], start: "18:45", end: "19:40", capacity: 20, instructor: "Dana Kim", location: "Main floor", description: "All belts in the Black Belt Club program." },
  { name: "Masters Club", days: [4], start: "19:45", end: "20:45", capacity: 8, instructor: "Dana Kim", location: "Main floor", description: "Small-group training for Masters Club students." },
  { name: "Poomsae (Forms)", days: [6], start: "10:20", end: "11:10", capacity: 16, instructor: "Sam Rivera", location: "Main floor", description: "Forms practice for all ranks." },
];

export type DemoSeedResult = {
  users: number;
  classes: number;
  /** Classes with an instructor signed up to teach them. */
  assigned: number;
};

/** Removes every demo record, then writes a fresh set around today's date. */
/**
 * True when the demo has nothing to show: no demo admin account, or no demo
 * classes left in the coming week (for example after a reset was missed).
 */
export async function demoDataMissing(now: Date = new Date()): Promise<boolean> {
  await dbConnect();
  const admin = await User.exists({ email: `admin@${DEMO_EMAIL_DOMAIN}` });
  if (!admin) return true;
  // Older demo data predates the Masters Club role.
  const masters = await User.exists({ email: `masters@${DEMO_EMAIL_DOMAIN}` });
  if (!masters) return true;
  // Older demo data had member accounts; the app is now instructors and admins only.
  const oldMember = await User.exists({ email: `member@${DEMO_EMAIL_DOMAIN}` });
  if (oldMember) return true;
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const upcoming = await ClassSession.exists({
    sourceId: /^demo-/,
    startsAt: { $gte: now, $lte: weekAhead },
  });
  if (!upcoming) return true;
  // Demo classes stand in for DK's timetable; older demo data marked them as admin-added.
  const oldManual = await ClassSession.exists({ sourceId: /^demo-/, source: "manual" });
  if (oldManual) return true;
  // Older demo data predates instructors signing up for classes.
  const taught = await ClassSession.exists({ sourceId: /^demo-/, teacherId: { $ne: null } });
  if (!taught) return true;
  // Older demo data predates attendance checks and multi-role accounts.
  const checked = await ClassSession.exists({ sourceId: /^demo-/, attendance: { $ne: null } });
  if (!checked) return true;
  const multi = await User.exists({ email: `staff3@${DEMO_EMAIL_DOMAIN}`, roles: "masters" });
  if (!multi) return true;
  // Older demo data predates classes with more than one instructor.
  const shared = await ClassSession.exists({ sourceId: /^demo-/, "coTeacherIds.0": { $exists: true } });
  return !shared;
}

export async function seedDemoData(now: Date = new Date()): Promise<DemoSeedResult> {
  await dbConnect();
  const tz = env.gymTimezone;

  // --- wipe previous demo data --------------------------------------------
  const oldUsers = await User.find({ email: { $regex: `@${DEMO_EMAIL_DOMAIN.replace(".", "\\.")}$` } }, { _id: 1 }).lean();
  const oldUserIds = oldUsers.map((u) => u._id);
  // Website-synced classes go too, so a reset never leaves the same class twice.
  const oldClasses = await ClassSession.find(
    { $or: [{ sourceId: { $regex: "^demo-" } }, { source: "website" }] },
    { _id: 1 },
  ).lean();
  const oldClassIds = oldClasses.map((c) => c._id);
  // Member bookings and time-clock punches from earlier versions of the demo.
  await mongoose.connection
    .collection("signups")
    .deleteMany({ $or: [{ classId: { $in: oldClassIds } }, { userId: { $in: oldUserIds } }] });
  await mongoose.connection.collection("punches").deleteMany({ userId: { $in: oldUserIds } });
  await ClassSession.deleteMany({ _id: { $in: oldClassIds } });
  await AuditLog.deleteMany({
    $or: [{ actorId: { $in: oldUserIds } }, { targetUserId: { $in: oldUserIds } }, { classId: { $in: oldClassIds } }],
  });
  // Classes an admin added by hand survive the reset: unhook them from the old demo people.
  await ClassSession.updateMany({ teacherId: { $in: oldUserIds } }, { $set: { teacherId: null } });
  await ClassSession.updateMany({ coTeacherIds: { $in: oldUserIds } }, { $pull: { coTeacherIds: { $in: oldUserIds } } });
  await ClassSession.updateMany({ assistantIds: { $in: oldUserIds } }, { $pull: { assistantIds: { $in: oldUserIds } } });
  await User.deleteMany({ _id: { $in: oldUserIds } });

  // Make sure unique indexes exist before inserting.
  await Promise.all([User.init(), ClassSession.init()]);

  // --- users ---------------------------------------------------------------
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userDocs = DEMO_ACCOUNTS.map((a) => ({
    name: a.name,
    email: a.email,
    role: a.role,
    roles: "roles" in a ? [...a.roles] : [],
    passwordHash,
    active: true,
  }));
  const users = await User.insertMany(userDocs);
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const admin = byEmail.get(`admin@${DEMO_EMAIL_DOMAIN}`)!;
  const staff = byEmail.get(`staff@${DEMO_EMAIL_DOMAIN}`)!;
  const staff2 = byEmail.get(`staff2@${DEMO_EMAIL_DOMAIN}`)!;
  const staff3 = byEmail.get(`staff3@${DEMO_EMAIL_DOMAIN}`)!;

  // --- classes: last 14 days through the next 21 ----------------------------
  // Past classes were taught by the usual instructor, so hours show up. About
  // a third of upcoming classes are left open for instructors to pick up.
  const teachers = new Map([
    ["Sam Rivera", staff],
    ["Chris Park", staff2],
    ["Jordan Lee", staff3],
    ["Dana Kim", admin],
  ]);
  const today = toLocalDateString(now, tz);
  const classDocs = [];
  let upcomingIndex = 0;
  for (let offset = -14; offset <= 21; offset += 1) {
    const date = addDaysToDateString(today, offset);
    const dayOfWeek = localDayOfWeek(localDateTimeToUtc(date, "12:00", tz), tz);
    for (const t of TIMETABLE) {
      if (!t.days.includes(dayOfWeek)) continue;
      const startsAt = localDateTimeToUtc(date, t.start, tz);
      const isPast = startsAt <= now;
      const open = !isPast && upcomingIndex++ % 3 === 1;
      const teacher = open ? null : teachers.get(t.instructor) ?? null;
      classDocs.push({
        sourceId: `demo-${date}-${t.start}-${t.name}`,
        source: "website" as const,
        name: t.name,
        description: t.description,
        instructor: teacher ? teacher.name : "",
        teacherId: teacher ? teacher._id : null,
        location: t.location,
        startsAt,
        endsAt: localDateTimeToUtc(date, t.end, tz),
        date,
        startTime: t.start,
        endTime: t.end,
        dayOfWeek,
        timezone: tz,
        maxCapacity: t.capacity,
        waitlistEnabled: true,
        cancelled: false,
        lastSeenAt: now,
        lastSyncedAt: now,
      });
    }
  }
  // --- Masters Club assists ---------------------------------------------------
  // Only assists an admin has confirmed count. Alex has met this month's
  // requirement, Taylor has one waiting for a check plus one signed up, and
  // Morgan hasn't signed up for any yet. Jordan (instructor + Masters) has one.
  const thisMonth = monthRange(now);
  const lastMonth = monthRange(now, -1);
  const alex = byEmail.get(`masters@${DEMO_EMAIL_DOMAIN}`)!;
  const taylor = byEmail.get(`masters2@${DEMO_EMAIL_DOMAIN}`)!;
  const morgan = byEmail.get(`masters3@${DEMO_EMAIL_DOMAIN}`)!;
  type Attendance = {
    checkedAt: Date;
    checkedBy: unknown;
    teacher: string | null;
    actualMinutes: number | null;
    coTeachers: Array<{ userId: unknown; status: string }>;
    assistants: Array<{ userId: unknown; status: string }>;
    note: string;
  };
  type Doc = (typeof classDocs)[number] & {
    assistantIds?: unknown[];
    coTeacherIds?: unknown[];
    attendance?: Attendance | null;
    coverageRequest?: { requestedBy: unknown; requestedAt: Date; reason: string; urgent: boolean } | null;
    dropRequests?: Array<{ userId: unknown; requestedAt: Date; reason: string }>;
  };
  const docs = classDocs as Doc[];
  const HOUR = 3_600_000;
  // Classes that ended more than a day and a half ago have been checked; the
  // most recent ones are still waiting, so "Check attendance" has work in it.
  const checkedBefore = new Date(now.getTime() - 36 * HOUR);
  const inRange = (d: Doc, start: Date, end: Date) => d.startsAt >= start && d.startsAt < end;
  const notTaughtBy = (d: Doc, id: unknown) => String(d.teacherId) !== String(id);
  const checkedThisMonth = docs.filter(
    (d) => inRange(d, thisMonth.start, thisMonth.endExclusive) && d.endsAt < checkedBefore,
  );
  const recentUnchecked = docs.filter((d) => d.endsAt < now && d.endsAt >= checkedBefore);
  const laterThisMonth = docs.filter((d) => inRange(d, thisMonth.start, thisMonth.endExclusive) && d.startsAt > now);
  const pastLastMonth = docs.filter((d) => inRange(d, lastMonth.start, lastMonth.endExclusive));
  const addAssist = (doc: Doc | undefined, userId: unknown) => {
    if (!doc) return;
    doc.assistantIds = [...(doc.assistantIds ?? []), userId];
  };
  addAssist(checkedThisMonth.at(-1), alex._id);
  addAssist(checkedThisMonth.at(-4), alex._id);
  addAssist(recentUnchecked.at(-1) ?? checkedThisMonth.at(-2), taylor._id);
  addAssist(laterThisMonth[2], taylor._id);
  addAssist(laterThisMonth[5], alex._id);
  addAssist(pastLastMonth[0], morgan._id);
  addAssist(pastLastMonth[1], alex._id);
  addAssist(pastLastMonth[1], taylor._id);
  // Jordan assists Masters Club class (Thursdays), which never clashes with the kickboxing Jordan teaches.
  const mastersClasses = docs.filter((d) => d.name === "Masters Club");
  addAssist(mastersClasses.filter((d) => d.endsAt < checkedBefore && inRange(d, thisMonth.start, thisMonth.endExclusive)).at(-1), staff3._id);
  addAssist(mastersClasses.find((d) => d.startsAt > now), staff3._id);

  // --- classes with more than one instructor ----------------------------------
  // Every instructor on a class gets its hours. Nobody is put on two
  // overlapping classes.
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const onIt = (d: Doc, id: unknown) =>
    same(d.teacherId, id) || (d.coTeacherIds ?? []).some((x) => same(x, id)) || (d.assistantIds ?? []).some((x) => same(x, id));
  const overlaps = (a: Doc, b: Doc) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;
  const addCoTeacher = (d: Doc, id: unknown) => {
    if (!d.teacherId || onIt(d, id)) return false;
    if (docs.some((o) => o !== d && overlaps(o, d) && onIt(o, id))) return false;
    d.coTeacherIds = [...(d.coTeacherIds ?? []), id];
    return true;
  };
  const coTeach = (pool: Doc[], id: unknown) => pool.find((d) => !same(d.teacherId, id) && addCoTeacher(d, id));
  // Sam co-taught a class earlier this month (checked), Chris co-taught one
  // that still needs a check, and Sam joins one later this week.
  coTeach([...checkedThisMonth].reverse(), staff._id);
  if (!coTeach([...recentUnchecked].reverse(), staff2._id)) coTeach([...recentUnchecked].reverse(), staff3._id);
  const weekOut = new Date(now.getTime() + 7 * 24 * HOUR);
  const samJoins = coTeach(
    docs.filter((d) => d.startsAt > new Date(now.getTime() + 50 * HOUR) && d.startsAt < weekOut),
    staff._id,
  );

  // --- attendance checks -------------------------------------------------------
  let excusedOne = false;
  for (const d of docs) {
    if (d.endsAt >= checkedBefore) continue;
    if (!d.teacherId && !(d.assistantIds ?? []).length) continue;
    const excuse = !excusedOne && d.teacherId && String(d.teacherId) === String(staff2._id) && d.endsAt > new Date(now.getTime() - 7 * 24 * HOUR);
    if (excuse) excusedOne = true;
    d.attendance = {
      checkedAt: new Date(d.endsAt.getTime() + 2 * HOUR),
      checkedBy: admin._id,
      teacher: d.teacherId ? (excuse ? "excused" : "attended") : null,
      actualMinutes: null,
      coTeachers: (d.coTeacherIds ?? []).map((userId) => ({ userId, status: "attended" })),
      assistants: (d.assistantIds ?? []).map((userId) => ({ userId, status: "attended" })),
      note: excuse ? "Sick day, class was covered by the front desk" : "",
    };
  }

  // --- a cover request and a late Masters drop, for the admin to handle -------
  const soon = (d: Doc, hours: number) => d.startsAt > now && d.startsAt.getTime() - now.getTime() < hours * HOUR;
  const samSoon =
    docs.find((d) => String(d.teacherId) === String(staff._id) && soon(d, 48)) ??
    docs.find((d) => String(d.teacherId) === String(staff._id) && d.startsAt > now);
  if (samSoon) {
    samSoon.coverageRequest = {
      requestedBy: staff._id,
      requestedAt: new Date(now.getTime() - 3 * HOUR),
      reason: "Family event that evening",
      urgent: false,
    };
  }
  const taylorDrop =
    docs.find((d) => soon(d, 24) && notTaughtBy(d, taylor._id) && !(d.assistantIds ?? []).length) ??
    docs.find((d) => soon(d, 72) && !(d.assistantIds ?? []).length);
  if (taylorDrop) {
    addAssist(taylorDrop, taylor._id);
    taylorDrop.dropRequests = [
      { userId: taylor._id, requestedAt: new Date(now.getTime() - 1 * HOUR), reason: "Work shift moved" },
    ];
  }

  const classes = await ClassSession.insertMany(classDocs);

  // A few history lines so the History tab isn't empty on a fresh demo.
  const byKey = new Map(classes.map((c) => [c.sourceId, c]));
  const ref = (d: Doc | undefined) => (d ? byKey.get(d.sourceId) : undefined);
  const entries: Array<Parameters<typeof audit>[0]> = [];
  const samCls = ref(samSoon);
  if (samCls) {
    entries.push({ actor: { id: String(staff._id), name: staff.name }, action: "coverage.request", cls: samCls, target: { _id: staff._id, name: staff.name }, reason: "Family event that evening" });
  }
  const dropCls = ref(taylorDrop);
  if (dropCls) {
    entries.push({ actor: { id: String(taylor._id), name: taylor.name }, action: "assist.signup", cls: dropCls, target: { _id: taylor._id, name: taylor.name } });
    entries.push({ actor: { id: String(taylor._id), name: taylor.name }, action: "assist.drop-request", cls: dropCls, target: { _id: taylor._id, name: taylor.name }, reason: "Work shift moved" });
  }
  const joinCls = ref(samJoins);
  if (joinCls) {
    entries.push({ actor: { id: String(staff._id), name: staff.name }, action: "teach.join", cls: joinCls, target: { _id: staff._id, name: staff.name } });
  }
  for (const d of docs.filter((x) => x.attendance).slice(-3)) {
    const cls = ref(d);
    if (cls) entries.push({ actor: { id: String(admin._id), name: admin.name }, action: "attendance.record", cls, after: { teacher: d.attendance?.teacher } });
  }
  for (const entry of entries) await audit(entry);

  const assigned = classes.filter((c) => c.teacherId).length;
  return { users: users.length, classes: classes.length, assigned };
}
