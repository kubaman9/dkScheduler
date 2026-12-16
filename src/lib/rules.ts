import { Setting } from "./models/Setting";
import { DEFAULT_MASTERS_REQUIREMENT, MASTERS_REQUIREMENT_KEY } from "./masters";

/**
 * Scheduling rules an admin can change. Values marked `proposed` come from
 * DKFA's requirements doc but aren't confirmed by leadership yet, so the app
 * labels them as proposed and keeps them editable.
 */
export type Rules = {
  /** An instructor can't drop a shift this close to its start; they ask for cover instead. */
  instructorDropHours: number;
  /** A Masters Club member dropping this close to a slot needs an admin to approve it. */
  mastersDropHours: number;
  /** Assists each Masters Club member owes per month. */
  mastersMonthlyAssists: number;
  /** Most assists a member can sign up for in a month. 0 means no cap. */
  mastersMonthlyMax: number;
  /** Assistant spots in a class unless the class sets its own. */
  assistantsPerClass: number;
};

export const RULE_DEFAULTS: Rules = {
  instructorDropHours: 48,
  mastersDropHours: 24,
  mastersMonthlyAssists: DEFAULT_MASTERS_REQUIREMENT,
  mastersMonthlyMax: 0,
  assistantsPerClass: 4,
};

/** Which rules the requirements doc still lists as unconfirmed. */
export const PROPOSED_RULES: Array<keyof Rules> = ["mastersDropHours", "mastersMonthlyAssists", "mastersMonthlyMax"];

const KEYS: Record<keyof Rules, string> = {
  instructorDropHours: "instructorDropHours",
  mastersDropHours: "mastersDropHours",
  mastersMonthlyAssists: MASTERS_REQUIREMENT_KEY,
  mastersMonthlyMax: "mastersMonthlyMax",
  assistantsPerClass: "assistantsPerClass",
};

export async function getRules(): Promise<Rules> {
  const docs = await Setting.find({ key: { $in: Object.values(KEYS) } }).lean();
  const byKey = new Map(docs.map((d) => [d.key, Number(d.value)]));
  const rules = { ...RULE_DEFAULTS };
  for (const name of Object.keys(KEYS) as Array<keyof Rules>) {
    const value = byKey.get(KEYS[name]);
    if (value !== undefined && Number.isInteger(value) && value >= 0) rules[name] = value;
  }
  return rules;
}

export async function setRules(patch: Partial<Rules>): Promise<Rules> {
  const ops = (Object.entries(patch) as Array<[keyof Rules, number | undefined]>)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ({
      updateOne: { filter: { key: KEYS[name] }, update: { $set: { value } }, upsert: true },
    }));
  if (ops.length) await Setting.bulkWrite(ops);
  return getRules();
}

/** Hours from now until a class starts (negative once it has started). */
export function hoursUntil(startsAt: Date, now: Date = new Date()): number {
  return (startsAt.getTime() - now.getTime()) / 3_600_000;
}

/** True when dropping now falls inside the no-drop window. */
export function insideWindow(startsAt: Date, windowHours: number, now: Date = new Date()): boolean {
  return hoursUntil(startsAt, now) < windowHours;
}
