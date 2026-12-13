/**
 * Reads DK Fitness Arts' weekly timetable from the gym's public website
 * (dkfitnessarts.com/schedule) and turns it into class occurrences.
 *
 * The page lists each weekday as a heading followed by "4:30 PM" / class name
 * pairs. We strip the markup to plain lines and walk them, so a theme or
 * layout change doesn't break the parser as long as that order holds.
 */

export const DAY_INDEX: Record<string, number> = {
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
};

export type WeeklyEntry = {
  /** 0 = Sunday. */
  dayOfWeek: number;
  /** 24-hour `HH:mm`. */
  startTime: string;
  name: string;
};

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const value = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** HTML → trimmed, non-empty text lines (one per element). */
export function htmlToLines(html: string): string[] {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    // Inline tags shouldn't split words ("<strong>5:45</strong> PM").
    .replace(/<\/?(strong|b|em|i|u|span|small|mark|sup|sub|a)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "\n");
  return decodeEntities(text)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const TIME_RE = /^(\d{1,2}):(\d{2})\s*([AP])\.?\s*M\.?$/i;

export function to24h(label: string): string | null {
  const match = TIME_RE.exec(label.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = match[3].toUpperCase() === "P";
  if (hour === 12) hour = pm ? 12 : 0;
  else if (pm) hour += 12;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Pull the weekly timetable out of the schedule page's HTML. Only looks after
 * the "Weekly class schedule" heading when the page has one.
 */
export function parseWeeklySchedule(html: string): WeeklyEntry[] {
  let lines = htmlToLines(html);
  const anchor = lines.findIndex((line) => /weekly class schedule/i.test(line));
  if (anchor >= 0) lines = lines.slice(anchor + 1);

  const entries: WeeklyEntry[] = [];
  let day: number | null = null;
  let pendingTime: string | null = null;

  for (const line of lines) {
    const upper = line.toUpperCase().replace(/[^A-Z]/g, "");
    if (Object.hasOwn(DAY_INDEX, upper) && line.length <= 12) {
      day = DAY_INDEX[upper];
      pendingTime = null;
      continue;
    }
    const time = to24h(line);
    if (time) {
      pendingTime = time;
      continue;
    }
    if (day !== null && pendingTime) {
      entries.push({ dayOfWeek: day, startTime: pendingTime, name: cleanName(line) });
      pendingTime = null;
      continue;
    }
    // Text after the timetable (e.g. "New to DKFA?") ends it.
    if (entries.length > 0 && day !== null) break;
  }
  return dedupe(entries);
}

function cleanName(name: string): string {
  return name.replace(/\s*[–—]\s*/g, "-").replace(/\s+/g, " ").trim().slice(0, 200);
}

function dedupe(entries: WeeklyEntry[]): WeeklyEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = `${entry.dayOfWeek}|${entry.startTime}|${entry.name.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Typical length and size by program; the website lists only start times. */
export function classDefaults(name: string): { minutes: number; capacity: number } {
  const n = name.toLowerCase();
  if (n.includes("tiger tot")) return { minutes: 30, capacity: 12 };
  if (n.includes("mighty kicker")) return { minutes: 35, capacity: 15 };
  if (n.includes("master")) return { minutes: 60, capacity: 8 };
  if (n.includes("kickboxing") || n.includes("sparring")) return { minutes: 60, capacity: 16 };
  return { minutes: 50, capacity: 20 };
}

function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function fromMinutes(total: number): string {
  const clamped = Math.min(total, 23 * 60 + 59);
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/**
 * End time from the program's usual length, cut short so it never runs into
 * the next class on the same day.
 */
export function withEndTimes(entries: WeeklyEntry[]): Array<WeeklyEntry & { endTime: string; capacity: number }> {
  return entries.map((entry) => {
    const { minutes, capacity } = classDefaults(entry.name);
    const start = toMinutes(entry.startTime);
    const next = entries
      .filter((other) => other.dayOfWeek === entry.dayOfWeek && toMinutes(other.startTime) > start)
      .map((other) => toMinutes(other.startTime))
      .sort((a, b) => a - b)[0];
    const end = next !== undefined ? Math.min(start + minutes, next) : start + minutes;
    return { ...entry, endTime: fromMinutes(Math.max(end, start + 15)), capacity };
  });
}

/** Loose name match so "Tiger Tots" lines up with "Tiger Tots (ages 4.5-6)". */
export function sameClassName(a: string, b: string): boolean {
  const norm = (value: string) =>
    value
      .toLowerCase()
      .replace(/\(.*?\)/g, "")
      .replace(/[^a-z0-9]+/g, "");
  const x = norm(a);
  const y = norm(b);
  return x.length > 0 && y.length > 0 && (x === y || x.startsWith(y) || y.startsWith(x));
}
