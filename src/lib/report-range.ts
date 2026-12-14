import { ApiError } from "./api";
import { env } from "./env";
import { payPeriodFor } from "./timesheets";
import { addDaysToDateString, daysBetweenDateStrings, lastDayOfMonth, localDateTimeToUtc, pad, toLocalDateString } from "./time";

export const REPORT_PRESETS = ["pay", "lastpay", "month", "lastmonth", "custom"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

export const MAX_REPORT_DAYS = 366;

export type ReportRange = { from: string; to: string; start: Date; endExclusive: Date };

/** Turns a preset (or a custom from/to) into gym-local dates and UTC bounds. */
export function resolveReportRange(
  preset: ReportPreset,
  custom: { from?: string; to?: string },
  now: Date = new Date(),
): ReportRange {
  const tz = env.gymTimezone;
  let from: string;
  let to: string;

  if (preset === "pay" || preset === "lastpay") {
    const period = payPeriodFor(
      now,
      { type: env.payPeriodType, anchor: env.payPeriodAnchor, timeZone: tz },
      preset === "pay" ? 0 : -1,
    );
    from = period.startDate;
    to = period.endDate;
  } else if (preset === "month" || preset === "lastmonth") {
    const [y, m] = toLocalDateString(now, tz).split("-").map(Number);
    const index = y * 12 + (m - 1) + (preset === "month" ? 0 : -1);
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    from = `${year}-${pad(month)}-01`;
    to = `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`;
  } else {
    if (!custom.from || !custom.to) throw new ApiError(400, "Pick a start and an end date.");
    from = custom.from;
    to = custom.to;
    if (to < from) throw new ApiError(400, "The end date is before the start date.");
    if (daysBetweenDateStrings(from, to) + 1 > MAX_REPORT_DAYS) {
      throw new ApiError(400, `A report can cover up to ${MAX_REPORT_DAYS} days.`);
    }
  }

  return {
    from,
    to,
    start: localDateTimeToUtc(from, "00:00", tz),
    endExclusive: localDateTimeToUtc(addDaysToDateString(to, 1), "00:00", tz),
  };
}
