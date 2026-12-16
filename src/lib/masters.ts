import { Types } from "mongoose";
import { env } from "./env";
import { ClassSession } from "./models/ClassSession";
import { Setting } from "./models/Setting";
import { User } from "./models/User";
import { withRole } from "./roles";
import { localDateTimeToUtc, pad, toLocalDateString } from "./time";

export const MASTERS_REQUIREMENT_KEY = "mastersMonthlyAssists";
/** DK's current rule: each Masters Club member assists 2 classes a month. */
export const DEFAULT_MASTERS_REQUIREMENT = 2;
/** Most Masters Club assistants one class takes. */
export const MAX_ASSISTANTS_PER_CLASS = 4;

export async function getMastersRequirement(): Promise<number> {
  const setting = await Setting.findOne({ key: MASTERS_REQUIREMENT_KEY }).lean();
  const value = Number(setting?.value);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_MASTERS_REQUIREMENT;
}

export async function setMastersRequirement(value: number): Promise<number> {
  await Setting.updateOne({ key: MASTERS_REQUIREMENT_KEY }, { $set: { value } }, { upsert: true });
  return value;
}

export type MonthRange = { month: string; label: string; start: Date; endExclusive: Date };

/** A calendar month in the gym's time zone; offset -1 is last month. */
export function monthRange(now: Date = new Date(), offset = 0): MonthRange {
  const tz = env.gymTimezone;
  const [y, m] = toLocalDateString(now, tz).split("-").map(Number);
  const index = y * 12 + (m - 1) + offset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const nextIndex = index + 1;
  const nextYear = Math.floor(nextIndex / 12);
  const nextMonth = (nextIndex % 12) + 1;
  const first = `${year}-${pad(month)}-01`;
  return {
    month: `${year}-${pad(month)}`,
    label: new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${first}T12:00:00Z`),
    ),
    start: localDateTimeToUtc(first, "00:00", tz),
    endExclusive: localDateTimeToUtc(`${nextYear}-${pad(nextMonth)}-01`, "00:00", tz),
  };
}

export type AssistLine = {
  id: string;
  name: string;
  date: string;
  startTime: string;
  /** The class has ended. */
  done: boolean;
  /** What an admin recorded: attended, no-show, excused, or null if not checked yet. */
  check: string | null;
};

export type MastersProgress = {
  userId: string;
  name: string;
  email: string;
  /** Assists an admin confirmed as attended this month. Only these count. */
  done: number;
  /** Finished classes still waiting for an attendance check. */
  awaitingCheck: number;
  /** Assists signed up for later this month. */
  upcoming: number;
  required: number;
  /** done >= required */
  met: boolean;
  /** done + awaitingCheck + upcoming >= required */
  onTrack: boolean;
  lines: AssistLine[];
};

/**
 * How many classes each Masters Club member has assisted (and signed up to
 * assist) in a month, against the monthly requirement.
 */
export async function loadMastersProgress(
  range: MonthRange,
  required: number,
  userIds: Types.ObjectId[] | "all",
  now: Date = new Date(),
): Promise<MastersProgress[]> {
  const userFilter: Record<string, unknown> = { active: true, ...withRole("masters") };
  if (userIds !== "all") userFilter._id = { $in: userIds };
  const members = await User.find(userFilter).select("name email").sort({ name: 1 }).lean();
  if (members.length === 0) return [];

  const classes = await ClassSession.find({
    assistantIds: { $in: members.map((m) => m._id) },
    cancelled: { $ne: true },
    startsAt: { $gte: range.start, $lt: range.endExclusive },
  })
    .select("name date startTime endsAt assistantIds attendance")
    .sort({ startsAt: 1 })
    .lean();

  return members.map((member) => {
    const mine = classes.filter((c) => (c.assistantIds ?? []).some((id) => id.equals(member._id)));
    const lines = mine.map((c) => ({
      id: String(c._id),
      name: c.name,
      date: c.date,
      startTime: c.startTime,
      done: c.endsAt < now,
      check: c.attendance?.assistants?.find((a) => a.userId.equals(member._id))?.status ?? null,
    }));
    // No credit without a confirmed "attended".
    const done = lines.filter((l) => l.done && l.check === "attended").length;
    const awaitingCheck = lines.filter((l) => l.done && !l.check).length;
    const upcoming = lines.filter((l) => !l.done).length;
    return {
      userId: String(member._id),
      name: member.name,
      email: member.email,
      done,
      awaitingCheck,
      upcoming,
      required,
      met: done >= required,
      onTrack: done + awaitingCheck + upcoming >= required,
      lines,
    };
  });
}
