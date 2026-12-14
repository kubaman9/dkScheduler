/**
 * Admin reports. Every report is a small table (columns + rows) with a few
 * headline figures, so the page, the CSV and the print view all come from
 * the same data.
 */

export const REPORT_KINDS = ["hours", "classes", "masters"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_TITLES: Record<ReportKind, string> = {
  hours: "Instructor hours",
  classes: "Classes",
  masters: "Masters Club assists",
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
  assistantIds: string[];
};

export type ReportPerson = { id: string; name: string; email: string; role: string; active: boolean };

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
 * Hours per instructor: classes that have ended count as taught (what
 * payroll pays), the rest as still scheduled. Cancelled classes never count.
 */
export function buildHoursReport(
  classes: ReportClass[],
  people: Map<string, ReportPerson>,
  range: { from: string; to: string },
  now: Date = new Date(),
): Report {
  type Acc = { taught: number; taughtHours: number; scheduled: number; scheduledHours: number };
  const byTeacher = new Map<string, Acc>();
  for (const c of classes) {
    if (c.cancelled || !c.teacherId) continue;
    const acc = byTeacher.get(c.teacherId) ?? { taught: 0, taughtHours: 0, scheduled: 0, scheduledHours: 0 };
    if (c.endsAt.getTime() <= now.getTime()) {
      acc.taught += 1;
      acc.taughtHours += hoursOf(c);
    } else {
      acc.scheduled += 1;
      acc.scheduledHours += hoursOf(c);
    }
    byTeacher.set(c.teacherId, acc);
  }

  const entries = [...byTeacher.entries()]
    .map(([id, acc]) => ({ person: people.get(id), acc }))
    .sort((a, b) => (a.person?.name ?? "~").localeCompare(b.person?.name ?? "~"));

  const rows: ReportCell[][] = entries.map(({ person, acc }) => [
    person?.name ?? "Removed account",
    person?.email ?? "",
    acc.taught,
    fmtHours(acc.taughtHours),
    acc.scheduled,
    fmtHours(acc.scheduledHours),
  ]);
  const sum = (key: keyof Acc) => entries.reduce((total, e) => total + e.acc[key], 0);
  const taughtHours = sum("taughtHours");
  const scheduledHours = sum("scheduledHours");

  return {
    ...base("hours", range.from, range.to, now),
    summary: [
      { label: "Hours taught", value: fmtHours(taughtHours) },
      { label: "Still scheduled", value: fmtHours(scheduledHours) },
      { label: "Instructors", value: String(entries.length) },
    ],
    columns: ["Instructor", "Email", "Classes taught", "Hours taught", "Classes ahead", "Hours ahead"],
    numeric: [false, false, true, true, true, true],
    rows,
    total: rows.length
      ? ["Total", "", sum("taught"), fmtHours(taughtHours), sum("scheduled"), fmtHours(scheduledHours)]
      : null,
    note: "Hours come from the classes each instructor is signed up to teach. A class counts as taught once it has ended.",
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
  const members = people.filter((p) => p.role === "masters" && p.active);
  const counts = new Map(members.map((m) => [m.id, { done: 0, ahead: 0 }]));
  for (const c of classes) {
    if (c.cancelled) continue;
    for (const id of c.assistantIds) {
      const acc = counts.get(id);
      if (!acc) continue;
      if (c.endsAt.getTime() <= now.getTime()) acc.done += 1;
      else acc.ahead += 1;
    }
  }
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
  const rows: ReportCell[][] = sorted.map((m) => {
    const acc = counts.get(m.id)!;
    return [m.name, m.email, acc.done, acc.ahead, acc.done + acc.ahead];
  });
  const done = sorted.reduce((t, m) => t + counts.get(m.id)!.done, 0);
  const ahead = sorted.reduce((t, m) => t + counts.get(m.id)!.ahead, 0);
  const none = sorted.filter((m) => counts.get(m.id)!.done + counts.get(m.id)!.ahead === 0).length;

  return {
    ...base("masters", range.from, range.to, now),
    summary: [
      { label: "Assists done", value: String(done) },
      { label: "Signed up ahead", value: String(ahead) },
      { label: "Members", value: String(members.length) },
      { label: "With none", value: String(none) },
    ],
    columns: ["Member", "Email", "Assisted", "Signed up ahead", "Total"],
    numeric: [false, false, true, true, true],
    rows,
    total: rows.length ? ["Total", "", done, ahead, done + ahead] : null,
    note: `The current requirement is ${requiredPerMonth} assist${requiredPerMonth === 1 ? "" : "s"} a month. Admin > Masters shows who's on track this month.`,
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
