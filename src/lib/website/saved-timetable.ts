import type { WeeklyEntry } from "./schedule";

/** When the timetable below was read from dkfitnessarts.com/schedule. */
export const SAVED_TIMETABLE_DATE = "2026-12-12";

/**
 * DK Fitness Arts' weekly timetable as the schedule page showed it on
 * SAVED_TIMETABLE_DATE. The website sync falls back to this when the live
 * page can't be read, so the week still fills in.
 */
export const SAVED_TIMETABLE: WeeklyEntry[] = [
  { dayOfWeek: 1, startTime: "16:30", name: "Intermediate + Orange Belts" },
  { dayOfWeek: 1, startTime: "17:30", name: "White & Yellow Belts" },
  { dayOfWeek: 1, startTime: "18:25", name: "Advanced + Blue-Black Belts" },
  { dayOfWeek: 2, startTime: "17:05", name: "Tiger Tots (ages 4.5-6)" },
  { dayOfWeek: 2, startTime: "17:45", name: "Mighty Kickers (ages 6-8)" },
  { dayOfWeek: 2, startTime: "18:25", name: "Sparring" },
  { dayOfWeek: 2, startTime: "19:35", name: "Adult & Teen Kickboxing" },
  { dayOfWeek: 3, startTime: "16:30", name: "White & Yellow Belts" },
  { dayOfWeek: 3, startTime: "17:25", name: "Intermediate + Orange Belts" },
  { dayOfWeek: 3, startTime: "18:25", name: "Advanced + Blue-Black Belts" },
  { dayOfWeek: 4, startTime: "16:30", name: "White & Yellow Belts" },
  { dayOfWeek: 4, startTime: "17:25", name: "Tiger Tots (ages 4.5-6)" },
  { dayOfWeek: 4, startTime: "18:05", name: "Mighty Kickers (ages 6-8)" },
  { dayOfWeek: 4, startTime: "18:45", name: "Black Belt Club" },
  { dayOfWeek: 4, startTime: "19:45", name: "Masters Club" },
  { dayOfWeek: 5, startTime: "17:20", name: "White & Yellow Belts" },
  { dayOfWeek: 5, startTime: "18:15", name: "Intermediate + Orange & Advanced Belts" },
  { dayOfWeek: 5, startTime: "19:15", name: "Adult & Teen Kickboxing" },
  { dayOfWeek: 6, startTime: "09:00", name: "Tiger Tots (ages 4.5-6)" },
  { dayOfWeek: 6, startTime: "09:40", name: "Mighty Kickers (ages 6-8)" },
  { dayOfWeek: 6, startTime: "10:20", name: "Poomsae (Forms)" },
  { dayOfWeek: 6, startTime: "11:15", name: "Sparring" },
];
