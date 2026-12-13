import {
  addDaysToDateString,
  daysBetweenDateStrings,
  lastDayOfMonth,
  localDateTimeToUtc,
  pad,
  toLocalDateString,
} from "./time";

export type PayPeriodType = "weekly" | "biweekly" | "semimonthly";

export type PayPeriod = {
  /** `YYYY-MM-DD` of the first day (inclusive), gym-local. */
  startDate: string;
  /** `YYYY-MM-DD` of the last day (inclusive), gym-local. */
  endDate: string;
  /** UTC instants that bound the period: [start, endExclusive). */
  start: Date;
  endExclusive: Date;
  label: string;
};

export type PayPeriodOptions = {
  type: PayPeriodType;
  /** `YYYY-MM-DD` anchor for weekly/biweekly periods. */
  anchor: string;
  timeZone: string;
};

/**
 * The pay period containing `reference`, shifted by `offset` periods
 * (-1 = previous period, +1 = next).
 */
export function payPeriodFor(reference: Date, options: PayPeriodOptions, offset = 0): PayPeriod {
  const { type, anchor, timeZone } = options;
  const localDate = toLocalDateString(reference, timeZone);

  let startDate: string;
  let endDate: string;

  if (type === "semimonthly") {
    const [year, month, day] = localDate.split("-").map(Number);
    // Index every half-month since year 0 so `offset` arithmetic is trivial.
    let index = year * 24 + (month - 1) * 2 + (day <= 15 ? 0 : 1) + offset;
    const half = ((index % 2) + 2) % 2;
    index = Math.floor(index / 2);
    const targetYear = Math.floor(index / 12);
    const targetMonth = (index % 12) + 1;
    if (half === 0) {
      startDate = `${targetYear}-${pad(targetMonth)}-01`;
      endDate = `${targetYear}-${pad(targetMonth)}-15`;
    } else {
      startDate = `${targetYear}-${pad(targetMonth)}-16`;
      endDate = `${targetYear}-${pad(targetMonth)}-${pad(lastDayOfMonth(targetYear, targetMonth))}`;
    }
  } else {
    const length = type === "weekly" ? 7 : 14;
    const elapsed = daysBetweenDateStrings(anchor, localDate);
    const periodIndex = Math.floor(elapsed / length) + offset;
    startDate = addDaysToDateString(anchor, periodIndex * length);
    endDate = addDaysToDateString(startDate, length - 1);
  }

  return {
    startDate,
    endDate,
    start: localDateTimeToUtc(startDate, "00:00", timeZone),
    endExclusive: localDateTimeToUtc(addDaysToDateString(endDate, 1), "00:00", timeZone),
    label: `${startDate} → ${endDate}`,
  };
}

export type TaughtClassLike = {
  _id: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string | Date;
  endsAt: string | Date;
  cancelled?: boolean;
};

export type TeachingStatus = "taught" | "upcoming" | "in progress";

export type TeachingLine = {
  classId: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  status: TeachingStatus;
};

export type TeachingSummary = {
  lines: TeachingLine[];
  /** Hours from classes that have finished: what payroll pays. */
  taughtHours: number;
  /** Hours from classes still ahead (or under way) in the period. */
  scheduledHours: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Turn the classes someone is signed up to teach into timesheet lines.
 * A class counts as taught once it has ended; cancelled classes never count.
 */
export function summarizeTeaching(classes: TaughtClassLike[], now: Date = new Date()): TeachingSummary {
  const lines: TeachingLine[] = [];
  let taughtMs = 0;
  let scheduledMs = 0;

  const ordered = [...classes]
    .filter((item) => !item.cancelled)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());

  for (const item of ordered) {
    const start = new Date(item.startsAt).getTime();
    const end = new Date(item.endsAt).getTime();
    const durationMs = Math.max(0, end - start);
    const status: TeachingStatus =
      end <= now.getTime() ? "taught" : start <= now.getTime() ? "in progress" : "upcoming";
    if (status === "taught") taughtMs += durationMs;
    else scheduledMs += durationMs;
    lines.push({
      classId: item._id,
      name: item.name,
      date: item.date,
      startTime: item.startTime,
      endTime: item.endTime,
      hours: round2(durationMs / 3_600_000),
      status,
    });
  }

  return {
    lines,
    taughtHours: round2(taughtMs / 3_600_000),
    scheduledHours: round2(scheduledMs / 3_600_000),
  };
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${pad(minutes)}m`;
}

/** Build a payroll CSV with one line per class taught. */
export function teachingToCsv(
  rows: Array<{
    userName: string;
    userEmail: string;
    date: string;
    className: string;
    start: string;
    end: string;
    hours: number;
    status: TeachingStatus;
  }>,
): string {
  const header = ["Name", "Email", "Date", "Class", "Start", "End", "Hours", "Status"];
  const escape = (value: string | number) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [row.userName, row.userEmail, row.date, row.className, row.start, row.end, row.hours.toFixed(2), row.status]
        .map(escape)
        .join(","),
    );
  }
  return lines.join("\n");
}
