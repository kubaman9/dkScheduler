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

export type PunchLike = {
  _id: string;
  type: "in" | "out";
  timestamp: string | Date;
  location?: string;
  note?: string;
};

export type Shift = {
  clockIn: PunchLike;
  clockOut: PunchLike | null;
  /** Milliseconds worked; for an open shift this is time so far. */
  durationMs: number;
  open: boolean;
};

export type ShiftSummary = {
  shifts: Shift[];
  /** Punches that could not be paired (e.g. an `out` with no matching `in`). */
  orphans: PunchLike[];
  totalMs: number;
  /** Total worked hours rounded to 2dp — what payroll cares about. */
  totalHours: number;
};

/**
 * Pair punches into shifts. Input may be in any order; ties are broken by
 * putting `in` before `out` so a same-second pair still forms a shift.
 *
 * `now` bounds an open shift so the UI can show a live running total.
 */
export function buildShifts(punches: PunchLike[], now: Date = new Date()): ShiftSummary {
  const ordered = [...punches].sort((a, b) => {
    const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    if (diff !== 0) return diff;
    if (a.type === b.type) return 0;
    return a.type === "in" ? -1 : 1;
  });

  const shifts: Shift[] = [];
  const orphans: PunchLike[] = [];
  let pendingIn: PunchLike | null = null;

  for (const punch of ordered) {
    if (punch.type === "in") {
      // Two `in`s in a row: the first one never got closed.
      if (pendingIn) orphans.push(pendingIn);
      pendingIn = punch;
      continue;
    }
    if (!pendingIn) {
      orphans.push(punch);
      continue;
    }
    const durationMs = Math.max(
      0,
      new Date(punch.timestamp).getTime() - new Date(pendingIn.timestamp).getTime(),
    );
    shifts.push({ clockIn: pendingIn, clockOut: punch, durationMs, open: false });
    pendingIn = null;
  }

  if (pendingIn) {
    const durationMs = Math.max(0, now.getTime() - new Date(pendingIn.timestamp).getTime());
    shifts.push({ clockIn: pendingIn, clockOut: null, durationMs, open: true });
  }

  const totalMs = shifts.reduce((sum, shift) => sum + shift.durationMs, 0);
  return {
    shifts,
    orphans,
    totalMs,
    totalHours: Math.round((totalMs / 3_600_000) * 100) / 100,
  };
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${pad(minutes)}m`;
}

/** Build a CSV export of shifts for payroll. */
export function shiftsToCsv(
  rows: Array<{
    userName: string;
    userEmail: string;
    date: string;
    clockIn: string;
    clockOut: string;
    hours: number;
    location: string;
    edited: boolean;
  }>,
): string {
  const header = ["Name", "Email", "Date", "Clock in", "Clock out", "Hours", "Location", "Edited"];
  const escape = (value: string | number | boolean) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.userName,
        row.userEmail,
        row.date,
        row.clockIn,
        row.clockOut,
        row.hours.toFixed(2),
        row.location,
        row.edited ? "yes" : "no",
      ]
        .map(escape)
        .join(","),
    );
  }
  return lines.join("\n");
}
