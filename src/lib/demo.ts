import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { dbConnect } from "./mongodb";
import { env } from "./env";
import { ClassSession } from "./models/ClassSession";
import { Punch } from "./models/Punch";
import { Signup } from "./models/Signup";
import { User } from "./models/User";
import { addDaysToDateString, localDateTimeToUtc, localDayOfWeek, toLocalDateString } from "./time";

/**
 * Demo data for the public live demo. Everything here is made up: fake people,
 * fake emails on the reserved `.example` domain and a sample weekly timetable.
 * Every demo record is tagged (`sourceId` starting with `demo-`, emails ending
 * in `@demo.example`) so a reset only ever touches demo data.
 */

export const DEMO_PASSWORD = "demo1234";
export const DEMO_EMAIL_DOMAIN = "demo.example";

export const DEMO_ACCOUNTS = [
  { role: "admin", name: "Dana Kim (demo admin)", email: `admin@${DEMO_EMAIL_DOMAIN}` },
  { role: "staff", name: "Sam Rivera (demo instructor)", email: `staff@${DEMO_EMAIL_DOMAIN}` },
  { role: "staff", name: "Chris Park (demo instructor)", email: `staff2@${DEMO_EMAIL_DOMAIN}` },
  { role: "member", name: "Alex Chen (demo member)", email: `member@${DEMO_EMAIL_DOMAIN}` },
] as const;

const EXTRA_MEMBERS = [
  "Jordan Lee",
  "Taylor Brooks",
  "Morgan Patel",
  "Casey Nguyen",
  "Riley Johnson",
  "Avery Garcia",
  "Quinn Murphy",
  "Jamie Santos",
  "Drew Wilson",
  "Parker Hayes",
];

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
  { name: "Adult & Teen Kickboxing", days: [2], start: "19:35", end: "20:35", capacity: 15, instructor: "Dana Kim", location: "Main floor", description: "High-energy striking and conditioning for ages 13 and up." },
  { name: "Adult & Teen Kickboxing", days: [5], start: "19:15", end: "20:15", capacity: 15, instructor: "Dana Kim", location: "Main floor", description: "High-energy striking and conditioning for ages 13 and up." },
  { name: "Black Belt Club", days: [4], start: "18:45", end: "19:40", capacity: 20, instructor: "Dana Kim", location: "Main floor", description: "All belts in the Black Belt Club program." },
  { name: "Masters Club", days: [4], start: "19:45", end: "20:45", capacity: 8, instructor: "Dana Kim", location: "Main floor", description: "Small-group training for Masters Club students." },
  { name: "Poomsae (Forms)", days: [6], start: "10:20", end: "11:10", capacity: 16, instructor: "Sam Rivera", location: "Main floor", description: "Forms practice for all ranks." },
];

export type DemoSeedResult = {
  users: number;
  classes: number;
  signups: number;
  punches: number;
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
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const upcoming = await ClassSession.exists({
    sourceId: /^demo-/,
    startsAt: { $gte: now, $lte: weekAhead },
  });
  return !upcoming;
}

export async function seedDemoData(now: Date = new Date()): Promise<DemoSeedResult> {
  await dbConnect();
  const tz = env.gymTimezone;

  // --- wipe previous demo data --------------------------------------------
  const oldUsers = await User.find({ email: { $regex: `@${DEMO_EMAIL_DOMAIN.replace(".", "\\.")}$` } }, { _id: 1 }).lean();
  const oldUserIds = oldUsers.map((u) => u._id);
  const oldClasses = await ClassSession.find({ sourceId: { $regex: "^demo-" } }, { _id: 1 }).lean();
  const oldClassIds = oldClasses.map((c) => c._id);
  await Signup.deleteMany({ $or: [{ classId: { $in: oldClassIds } }, { userId: { $in: oldUserIds } }] });
  await Punch.deleteMany({ userId: { $in: oldUserIds } });
  await ClassSession.deleteMany({ _id: { $in: oldClassIds } });
  await User.deleteMany({ _id: { $in: oldUserIds } });

  // Make sure unique indexes exist before inserting.
  await Promise.all([User.init(), ClassSession.init(), Signup.init(), Punch.init()]);

  // --- users ---------------------------------------------------------------
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userDocs = [
    ...DEMO_ACCOUNTS.map((a) => ({ name: a.name, email: a.email, role: a.role, passwordHash, active: true })),
    ...EXTRA_MEMBERS.map((name) => ({
      name,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${DEMO_EMAIL_DOMAIN}`,
      role: "member" as const,
      passwordHash,
      active: true,
    })),
  ];
  const users = await User.insertMany(userDocs);
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const admin = byEmail.get(`admin@${DEMO_EMAIL_DOMAIN}`)!;
  const staff = byEmail.get(`staff@${DEMO_EMAIL_DOMAIN}`)!;
  const staff2 = byEmail.get(`staff2@${DEMO_EMAIL_DOMAIN}`)!;
  const member = byEmail.get(`member@${DEMO_EMAIL_DOMAIN}`)!;
  const extras = users.filter((u) => u.role === "member" && !u._id.equals(member._id));

  // --- classes: last 7 days through the next 21 -----------------------------
  const today = toLocalDateString(now, tz);
  const classDocs = [];
  for (let offset = -7; offset <= 21; offset += 1) {
    const date = addDaysToDateString(today, offset);
    const dayOfWeek = localDayOfWeek(localDateTimeToUtc(date, "12:00", tz), tz);
    for (const t of TIMETABLE) {
      if (!t.days.includes(dayOfWeek)) continue;
      classDocs.push({
        sourceId: `demo-${date}-${t.start}-${t.name}`,
        source: "manual" as const,
        name: t.name,
        description: t.description,
        instructor: t.instructor,
        location: t.location,
        startsAt: localDateTimeToUtc(date, t.start, tz),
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
  const classes = await ClassSession.insertMany(classDocs);
  const upcoming = classes.filter((c) => c.startsAt > now).sort((a, b) => +a.startsAt - +b.startsAt);

  // --- signups ---------------------------------------------------------------
  const signups: { classId: Types.ObjectId; userId: Types.ObjectId; status: "booked" | "waitlisted"; createdAt: Date }[] = [];
  let tick = now.getTime() - 3 * 24 * 3600_000;
  const add = (classId: Types.ObjectId, userId: Types.ObjectId, status: "booked" | "waitlisted") => {
    tick += 60_000;
    signups.push({ classId, userId, status, createdAt: new Date(tick) });
  };

  let shownFull = false;
  upcoming.forEach((cls, index) => {
    if (cls.name === "Masters Club" && !shownFull) {
      // The next Masters Club class is full with a waitlist, to show that flow.
      shownFull = true;
      extras.slice(0, cls.maxCapacity).forEach((u) => add(cls._id, u._id, "booked"));
      extras.slice(cls.maxCapacity, cls.maxCapacity + 2).forEach((u) => add(cls._id, u._id, "waitlisted"));
      return;
    }
    const count = Math.min(cls.maxCapacity - 1, 2 + ((index * 7) % 6));
    extras.slice(0, count).forEach((u) => add(cls._id, u._id, "booked"));
  });

  // The demo member already has two classes booked.
  const memberClasses = upcoming.filter((c) => c.name === "Adult & Teen Kickboxing").slice(0, 2);
  memberClasses.forEach((c) => add(c._id, member._id, "booked"));
  await Signup.insertMany(signups);

  // --- punches: each instructor's shifts over the last two weeks, built from
  // the classes they teach (in 20 minutes before the first, out 15 after the last).
  const instructors = new Map([
    ["Sam Rivera", staff._id],
    ["Chris Park", staff2._id],
    ["Dana Kim", admin._id],
  ]);
  const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const punches = [];
  for (let offset = -14; offset <= -1; offset += 1) {
    const date = addDaysToDateString(today, offset);
    const dow = localDayOfWeek(localDateTimeToUtc(date, "12:00", tz), tz);
    for (const [name, userId] of instructors) {
      const taught = TIMETABLE.filter((t) => t.instructor === name && t.days.includes(dow));
      if (taught.length === 0) continue;
      const first = Math.min(...taught.map((t) => toMinutes(t.start))) - 20;
      const last = Math.max(...taught.map((t) => toMinutes(t.end))) + 15;
      punches.push(
        { userId, type: "in", timestamp: localDateTimeToUtc(date, toClock(first), tz), location: "Front desk", source: "web" },
        { userId, type: "out", timestamp: localDateTimeToUtc(date, toClock(last), tz), location: "Front desk", source: "web" },
      );
    }
  }
  await Punch.insertMany(punches);

  return { users: users.length, classes: classes.length, signups: signups.length, punches: punches.length };
}
