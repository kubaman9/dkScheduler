import * as cheerio from "cheerio";
import { pad } from "../time";

/**
 * Pure parsers for ZenPlanner's public site markup. Kept free of network and
 * database code so `tests/zenplanner-parse.test.ts` can exercise them against
 * saved fixtures — when ZenPlanner changes their HTML, these tests are what
 * tells us the scraper broke.
 */

export type MonthOccurrence = {
  /** ZenPlanner appointment GUID. */
  sourceId: string;
  /** Gym-local `YYYY-MM-DD`. */
  date: string;
  /** Gym-local `HH:mm` (24h). */
  startTime: string;
  name: string;
  detailPath: string;
};

export type MonthCalendar = {
  year: number;
  month: number; // 1-12
  occurrences: MonthOccurrence[];
  warnings: string[];
};

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** `"9AM Tiger Tots"` / `"10:20 AM Poomsae (Forms)"` -> time + class name. */
export function splitTimeAndName(raw: string): { startTime: string; name: string } | null {
  const text = raw.replace(/\s+/g, " ").trim();
  const match = text.match(/^(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M\.?\s+(.+)$/i);
  if (!match) return null;

  const [, hourRaw, minuteRaw, meridiemRaw, name] = match;
  let hour = Number(hourRaw);
  if (hour < 1 || hour > 12) return null;
  const meridiem = meridiemRaw.toUpperCase();
  if (meridiem === "P" && hour !== 12) hour += 12;
  if (meridiem === "A" && hour === 12) hour = 0;

  const minute = Number(minuteRaw ?? "0");
  if (!Number.isFinite(minute) || minute > 59) return null;

  return { startTime: `${pad(hour)}:${pad(minute)}`, name: name.trim() };
}

/** `"9:30 AM"` -> `"09:30"`. Returns null when unparseable. */
export function parseClockTime(raw: string): string | null {
  const match = raw.replace(/\s+/g, " ").trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M\.?$/i);
  if (!match) return null;
  const parsed = splitTimeAndName(`${match[0]} x`);
  return parsed ? parsed.startTime : null;
}

/** `"9:00 AM - 9:30 AM"` -> both ends. */
export function parseTimeRange(raw: string): { startTime: string; endTime: string } | null {
  const parts = raw.split(/\s*(?:-|–|—|to)\s*/i).filter(Boolean);
  if (parts.length < 2) return null;
  const startTime = parseClockTime(parts[0]);
  const endTime = parseClockTime(parts[1]);
  if (!startTime || !endTime) return null;
  return { startTime, endTime };
}

function parseMonthHeading(heading: string): { year: number; month: number } | null {
  const match = heading.replace(/\s+/g, " ").trim().match(/([A-Za-z]+)\s+(\d{4})/);
  if (!match) return null;
  const month = MONTHS.indexOf(match[1].toLowerCase()) + 1;
  if (month === 0) return null;
  return { year: Number(match[2]), month };
}

/**
 * Parse a `calendar.cfm?view=MONTH` page.
 *
 * The grid is a `table.month.calendar`; every day cell holds a `.dayLabel`
 * followed by one clickable `div[id]` per class occurrence, whose text is
 * `"<time> <class name>"` and whose id is the appointment GUID.
 */
export function parseMonthCalendar(html: string, fallback?: { year: number; month: number }): MonthCalendar {
  const $ = cheerio.load(html);
  const warnings: string[] = [];

  const heading = $("h2").first().text();
  const parsedHeading = parseMonthHeading(heading) ?? fallback ?? null;
  if (!parsedHeading) {
    throw new Error(`Could not determine the calendar month (heading was "${heading.trim()}").`);
  }
  const { year, month } = parsedHeading;

  const table = $("table.month.calendar");
  if (table.length === 0) {
    throw new Error("Calendar grid not found — ZenPlanner's markup may have changed.");
  }

  const occurrences: MonthOccurrence[] = [];
  const seen = new Set<string>();

  table.find("td").each((_, cell) => {
    const $cell = $(cell);
    const dayLabel = $cell.find(".dayLabel").first().text().trim();
    if (!dayLabel) return;

    // Cells without `thisMonth` are the greyed-out leading/trailing days of
    // adjacent months; ZenPlanner never renders classes in them.
    const classes = ($cell.attr("class") ?? "").split(/\s+/);
    if (!classes.includes("thisMonth")) return;

    const day = Number(dayLabel);
    if (!Number.isFinite(day) || day < 1 || day > 31) return;
    const date = `${year}-${pad(month)}-${pad(day)}`;

    $cell.find("div[id]").each((__, node) => {
      const $node = $(node);
      const sourceId = ($node.attr("id") ?? "").trim();
      if (!sourceId || $node.hasClass("dayLabel")) return;

      const text = $node.text().replace(/\s+/g, " ").trim();
      if (!text) return;

      const split = splitTimeAndName(text);
      if (!split) {
        warnings.push(`Skipped unparseable entry on ${date}: "${text}"`);
        return;
      }

      const onclick = $node.attr("onclick") ?? "";
      const hrefMatch = onclick.match(/['"]([^'"]*enrollment\.cfm[^'"]*)['"]/i);
      const detailPath = hrefMatch ? hrefMatch[1] : `enrollment.cfm?appointmentId=${sourceId}`;

      if (seen.has(sourceId)) return;
      seen.add(sourceId);

      occurrences.push({ sourceId, date, startTime: split.startTime, name: split.name, detailPath });
    });
  });

  if (occurrences.length === 0) {
    warnings.push(`No classes found for ${year}-${pad(month)}.`);
  }

  return { year, month, occurrences, warnings };
}

export type OccurrenceDetail = {
  name?: string;
  description?: string;
  location?: string;
  instructor?: string;
  startTime?: string;
  endTime?: string;
  date?: string;
  capacity?: number | null;
};

/** Parse an `enrollment.cfm?appointmentId=…` page for the fields the grid omits. */
export function parseOccurrenceDetail(html: string): OccurrenceDetail {
  const $ = cheerio.load(html);
  const detail: OccurrenceDetail = {};

  const title = $('span[style*="14pt"]').first().text().replace(/\s+/g, " ").trim();
  if (title) detail.name = title;

  const description = $("#Description").first().text().replace(/\s+/g, " ").trim();
  if (description) detail.description = description;

  // Label/value table: Date | Time | Location | Staff | Spots …
  $("tr").each((_, row) => {
    const cells = $(row).children("td");
    if (cells.length < 2) return;
    const label = $(cells[0]).text().replace(/\s+/g, " ").trim().toLowerCase();
    const value = $(cells[1]).text().replace(/\s+/g, " ").trim();
    if (!label || !value) return;

    if (label === "time") {
      const range = parseTimeRange(value);
      if (range) {
        detail.startTime = range.startTime;
        detail.endTime = range.endTime;
      } else {
        const single = parseClockTime(value);
        if (single) detail.startTime = single;
      }
    } else if (label === "location") {
      detail.location = value;
    } else if (label === "date") {
      const parsedDate = parseLongDate(value);
      if (parsedDate) detail.date = parsedDate;
    } else if (/^(staff|instructor|coach|trainer|teacher)$/.test(label)) {
      detail.instructor = value;
    } else if (/(capacity|spots|size|max)/.test(label)) {
      const capacity = value.match(/\d+/);
      if (capacity) detail.capacity = Number(capacity[0]);
    }
  });

  return detail;
}

/** `"Saturday August 1, 2026"` -> `"2026-08-01"`. */
export function parseLongDate(raw: string): string | null {
  const match = raw.replace(/\s+/g, " ").trim().match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (!match) return null;
  const month = MONTHS.indexOf(match[1].toLowerCase()) + 1;
  if (month === 0) return null;
  return `${match[3]}-${pad(month)}-${pad(Number(match[2]))}`;
}

/** Fallback end time when the source doesn't give one. */
export function addMinutesToClockString(time: string, minutes: number): string {
  const [hour, minute] = time.split(":").map(Number);
  const total = (hour * 60 + minute + minutes) % (24 * 60);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}
