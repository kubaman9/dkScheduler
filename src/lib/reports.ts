/**
 * Admin reports. Every report is a small table (columns + rows) with a few
 * headline figures, so the page, the CSV and the print view all come from
 * the same data.
 */

import { attendanceFor, instructorIds } from "./instructors";

export const REPORT_KINDS = ["hours", "classes", "masters", "coverage"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_TITLES: Record<ReportKind, string> = {
  hours: "Instructor hours",
  classes: "Classes",
  masters: "Masters Club assists",
  coverage: "Coverage and attendance",
};

export type ReportCell = string | number;

export type Report = {
  kind: ReportKind;
  title: string;
  from: string;
  to: string;
  label: string;
  generatedAt: string;
  summary: Array<{ label: string; value: string }>;
  columns: string[];
  /** Columns that hold numbers, so the page can right-align them. */
  numeric: boolean[];
  rows: ReportCell[][];
  /** Totals line, when adding the column up makes sense. */
  total: ReportCell[] | null;
  note: string;
};

/** What a report needs to know about one class. */
export type ReportClass = {
  name: string;
  startsAt: Date;
  endsAt: Date;
  cancelled: boolean;
  teacherId: string | null;
  /** Extra instructors; each gets the class hours too. */
  coTeacherIds?: string[];
  assistantIds: string[];
  /** What an admin recorded after the class. */
  attendance?: {
    teacher: string | null;
    actualMinutes: number | null;
    assistants: Array<{ userId: string; status: string }>;
    coTeachers?: Array<{ userId: string; status: string }>;
  } | null;
};

export type ReportPerson = {
  id: string;
  name: string;
  email: string;
  role: string;
  /** Every role the person holds. Defaults to just `role`. */
  roles?: string[];
  active: boolean;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const hoursOf = (c: ReportClass) => Math.max(0, c.endsAt.getTime() - c.startsAt.getTime()) / 3_600_000;
const fmtHours = (value: number) => round2(value).toFixed(2);

function base(kind: ReportKind, from: string, to: string, now: Date) {
  return {
    kind,
    title: REPORT_TITLES[kind],
    from,
    to,
    label: from === to ? from : `${from} to ${to}`,
    generatedAt: now.toISOString(),
  };
}

/**
 * Hours per instructor. Scheduled hours are the length of classes that have
 * ended; confirmed hours are what an admin checked as worked, which is what
 * payroll pays. Cancelled classes never count.
 */
export function buildHoursReport(
  classes: ReportClass[],
  people: Map<string, ReportPerson>,
  range: { from: string; to: string },
  now: Date = new Date(),
): Report {
  type Acc = {
    taught: number;
    taughtHours: number;
    confirmedHours: number;
    awaiting: number;
    scheduled: number;
    scheduledHours: number;
  };
  const empty = (): Acc => ({ taught: 0, taughtHours: 0, confirmedHours: 0, awaiting: 0, scheduled: 0, scheduledHours: 0 });
  const byTeacher = new Map<string, Acc>();
  for (const c of classes) {
    if (c.cancelled) continue;
    for (const teacherId of instructorIds(c)) {
      const acc = byTeacher.get(teacherId) ?? empty();
      if (c.endsAt.getTime() <= now.getTime()) {
        acc.taught += 1;
        acc.taughtHours += hoursOf(c);
        const check = attendanceFor(c, teacherId);
        const recorded = check?.teacher;
        if (recorded === "attended") {
          const actual = check?.actualMinutes;
          acc.confirmedHours += actual !== null && actual !== undefined ? actual / 60 : hoursOf(c);
        } else if (!recorded) {
          acc.awaiting += 1;
        }
      } else {
        acc.scheduled += 1;
        acc.scheduledHours += hoursOf(c);
      }
      byTeacher.set(teacherId, acc);
    }
  }

  const entries = [...byTeacher.entries()]
    .map(([id, acc]) => ({ person: people.get(id), acc }))
    .sort((a, b) => (a.person?.name ?? "~").localeCompare(b.person?.name ?? "~"));

  const rows: ReportCell[][] = entries.map(({ person, acc }) => [
    person?.name ?? "Removed account",
    person?.email ?? "",
    acc.taught,
    fmtHours(acc.taughtHours),
    fmtHours(acc.confirmedHours),
    acc.awaiting,
    fmtHours(acc.scheduledHours),
  ]);
  const sum = (key: keyof Acc) => entries.reduce((total, e) => total + e.acc[key], 0);
  const taughtHours = sum("taughtHours");
  const confirmedHours = sum("confirmedHours");
  const scheduledHours = sum("scheduledHours");
  const awaiting = sum("awaiting");

  return {
    ...base("hours", range.from, range.to, now),
    summary: [
      { label: "Confirmed hours", value: fmtHours(confirmedHours) },
      { label: "Hours held", value: fmtHours(taughtHours) },
      { label: "Awaiting check", value: String(awaiting) },
      { label: "Still ahead", value: fmtHours(scheduledHours) },
    ],
    columns: ["Instructor", "Email", "Classes held", "Hours held", "Confirmed h", "Awaiting check", "Hours ahead"],
    numeric: [false, false, true, true, true, true, true],
    rows,
    total: rows.length
      ? ["Total", "", sum("taught"), fmtHours(taughtHours), fmtHours(confirmedHours), awaiting, fmtHours(scheduledHours)]
      : null,
    note:
      awaiting > 0
        ? `Payroll uses confirmed hours. ${awaiting} finished class${awaiting === 1 ? " still needs" : "es still need"} an attendance check under Admin > Coverage.`
        : "Payroll uses confirmed hours: classes an admin checked as taught, with the actual time when it differed.",
  };
}

/** One line per class name: how often it ran, its hours and how well it was covered. */
export function buildClassesReport(
  classes: ReportClass[],
  range: { from: string; to: string },
  now: Date = new Date(),
): Report {
  type Acc = { held: number; hours: number; covered: number; uncovered: number; cancelled: number; assists: number };
  const byName = new Map<string, Acc>();
  for (const c of classes) {
    const acc = byName.get(c.name) ?? { held: 0, hours: 0, covered: 0, uncovered: 0, cancelled: 0, assists: 0 };
    if (c.cancelled) {
      acc.cancelled += 1;
    } else {
      acc.held += 1;
      acc.hours += hoursOf(c);
      if (c.teacherId) acc.covered += 1;
      else acc.uncovered += 1;
      acc.assists += c.assistantIds.length;
    }
    byName.set(c.name, acc);
  }
  const entries = [...byName.entries()].sort((a, b) => b[1].held - a[1].held || a[0].localeCompare(b[0]));
  const rows: ReportCell[][] = entries.map(([name, acc]) => [
    name,
    acc.held,
    fmtHours(acc.hours),
    acc.covered,
    acc.uncovered,
    acc.cancelled,
    acc.assists,
  ]);
  const sum = (key: keyof Acc) => entries.reduce((total, [, acc]) => total + acc[key], 0);
  const uncovered = sum("uncovered");
  const future = classes.filter((c) => !c.cancelled && !c.teacherId && c.endsAt.getTime() > now.getTime()).length;

  return {
    ...base("classes", range.from, range.to, now),
    summary: [
      { label: "Classes", value: String(sum("held")) },
      { label: "Class hours", value: fmtHours(sum("hours")) },
      { label: "No instructor", value: String(uncovered) },
      { label: "Cancelled", value: String(sum("cancelled")) },
    ],
    columns: ["Class", "Times run", "Hours", "With instructor", "No instructor", "Cancelled", "Assists"],
    numeric: [false, true, true, true, true, true, true],
    rows,
    total: rows.length
      ? ["Total", sum("held"), fmtHours(sum("hours")), sum("covered"), uncovered, sum("cancelled"), sum("assists")]
      : null,
    note:
      future > 0
        ? `${future} upcoming class${future === 1 ? " still needs" : "es still need"} an instructor.`
        : "Every upcoming class in this range has an instructor.",
  };
}

/**
 * Assists per Masters Club member. `requiredPerMonth` is shown for context;
 * a range can span part of a month, so the report doesn't mark anyone short.
 */
export function buildMastersReport(
  classes: ReportClass[],
  people: ReportPerson[],
  range: { from: string; to: string },
  requiredPerMonth: number,
  now: Date = new Date(),
): Report {
  const members = people.filter((p) => (p.roles ?? [p.role]).includes("masters") && p.active);
  const counts = new Map(members.map((m) => [m.id, { done: 0, awaiting: 0, missed: 0, ahead: 0 }]));
  for (const c of classes) {
    if (c.cancelled) continue;
    for (const id of c.assistantIds) {
      const acc = counts.get(id);
      if (!acc) continue;
      if (c.endsAt.getTime() > now.getTime()) {
        acc.ahead += 1;
        continue;
      }
      // Credit only once an admin confirms they were there.
      const status = c.attendance?.assistants.find((a) => a.userId === id)?.status;
      if (status === "attended") acc.done += 1;
      else if (status === "no-show") acc.missed += 1;
      else if (!status) acc.awaiting += 1;
    }
  }
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
  const rows: ReportCell[][] = sorted.map((m) => {
    const acc = counts.get(m.id)!;
    return [m.name, m.email, acc.done, acc.awaiting, acc.missed, acc.ahead];
  });
  const total = (key: "done" | "awaiting" | "missed" | "ahead") =>
    sorted.reduce((t, m) => t + counts.get(m.id)![key], 0);
  const none = sorted.filter((m) => {
    const acc = counts.get(m.id)!;
    return acc.done + acc.awaiting + acc.ahead === 0;
  }).length;

  return {
    ...base("masters", range.from, range.to, now),
    summary: [
      { label: "Confirmed assists", value: String(total("done")) },
      { label: "Awaiting check", value: String(total("awaiting")) },
      { label: "Signed up ahead", value: String(total("ahead")) },
      { label: "With none", value: String(none) },
    ],
    columns: ["Member", "Email", "Confirmed", "Awaiting check", "No-show", "Signed up ahead"],
    numeric: [false, false, true, true, true, true],
    rows,
    total: rows.length ? ["Total", "", total("done"), total("awaiting"), total("missed"), total("ahead")] : null,
    note: `Assists count only once an admin confirms attendance. The proposed requirement is ${requiredPerMonth} a month; Admin > Masters shows who's on track.`,
  };
}

/** What the coverage report needs about one class (see lib/coverage.ts). */
export type CoverageRow = {
  date: string;
  startTime: string;
  name: string;
  teacher: string | null;
  status: string;
  assistants: number;
  assistantCapacity: number;
  flags: string[];
  note: string;
};

/** Every class in the range with its status: open shifts, cover requests, checks, no-shows. */
export function buildCoverageReport(rows: CoverageRow[], range: { from: string; to: string }, now: Date = new Date()): Report {
  const count = (flag: string) => rows.filter((r) => r.flags.includes(flag)).length;
  const completed = rows.filter((r) => r.status === "Completed").length;
  return {
    ...base("coverage", range.from, range.to, now),
    summary: [
      { label: "Need an instructor", value: String(count("open")) },
      { label: "Cover requested", value: String(count("cover")) },
      { label: "Awaiting check", value: String(count("check")) },
      { label: "No-shows", value: String(count("no-show")) },
    ],
    columns: ["Date", "Start", "Class", "Instructor", "Status", "Assistants", "Notes"],
    numeric: [false, false, false, false, false, true, false],
    rows: rows.map((r) => [
      r.date,
      r.startTime,
      r.name,
      r.teacher ?? "",
      r.status,
      `${r.assistants}/${r.assistantCapacity}`,
      r.note,
    ]),
    total: null,
    note: `${completed} of ${rows.length} classes are confirmed as completed. Late drops waiting on an admin: ${count("drop")}.`,
  };
}

const csvEscape = (value: ReportCell) => {
  const text = String(value);
  // Leading = + - @ would be read as a formula by spreadsheet apps.
  const safe = /^[=+\-@]/.test(text) && typeof value !== "number" ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The same table as a CSV, with the totals line at the bottom. */
export function reportToCsv(report: Report): string {
  const lines = [report.columns.map(csvEscape).join(",")];
  for (const row of report.rows) lines.push(row.map(csvEscape).join(","));
  if (report.total) lines.push(report.total.map(csvEscape).join(","));
  return lines.join("\n");
}
