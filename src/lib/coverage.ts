import { Types } from "mongoose";
import { ClassSession } from "./models/ClassSession";
import { User } from "./models/User";

export type CoverageFlag = "open" | "cover" | "urgent" | "drop" | "check" | "no-show";

export type CoverageItem = {
  _id: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  hours: number;
  ended: boolean;
  teacher: { id: string; name: string } | null;
  /** Extra instructors teaching alongside the lead. */
  coTeachers: Array<{ id: string; name: string; status: string | null }>;
  coverageRequest: { name: string; reason: string; urgent: boolean; requestedAt: string } | null;
  assistants: Array<{ id: string; name: string; status: string | null }>;
  assistantCapacity: number;
  dropRequests: Array<{ userId: string; name: string; reason: string; requestedAt: string }>;
  attendance: { teacher: string | null; actualMinutes: number | null; checkedAt: string; note: string } | null;
  flags: CoverageFlag[];
  /** One plain-language status, for the card's badge. */
  status: string;
};

export type CoverageSummary = { open: number; cover: number; drop: number; check: number };

/** Statuses from the requirements doc's lifecycle, worked out from the record. */
export function statusFor(item: Pick<CoverageItem, "flags" | "teacher" | "ended" | "attendance">): string {
  if (item.flags.includes("urgent")) return "Absence reported";
  if (item.flags.includes("cover")) return "Coverage requested";
  if (item.flags.includes("no-show")) return "No-show";
  if (item.attendance?.teacher === "excused") return "Excused";
  if (item.attendance?.teacher === "attended") return "Completed";
  if (item.flags.includes("check")) return "Needs attendance check";
  if (!item.teacher) return item.ended ? "Ran without an instructor" : "Needs an instructor";
  if (item.flags.includes("drop")) return "Masters drop asked";
  return "Confirmed";
}

export async function loadCoverage(opts: {
  start: Date;
  endExclusive: Date;
  person?: Types.ObjectId;
  assistantsPerClass: number;
  now?: Date;
}): Promise<CoverageItem[]> {
  const now = opts.now ?? new Date();
  const filter: Record<string, unknown> = {
    startsAt: { $gte: opts.start, $lt: opts.endExclusive },
    cancelled: { $ne: true },
  };
  if (opts.person) {
    filter.$or = [
      { teacherId: opts.person },
      { coTeacherIds: opts.person },
      { assistantIds: opts.person },
      { "dropRequests.userId": opts.person },
    ];
  }
  const classes = await ClassSession.find(filter)
    .select(
      "name date startTime endTime startsAt endsAt teacherId coTeacherIds instructor assistantIds assistantCapacity coverageRequest dropRequests attendance",
    )
    .sort({ startsAt: 1 })
    .limit(1500)
    .lean();

  const ids = new Set<string>();
  for (const c of classes) {
    if (c.teacherId) ids.add(String(c.teacherId));
    for (const t of c.coTeacherIds ?? []) ids.add(String(t));
    for (const a of c.assistantIds ?? []) ids.add(String(a));
    for (const r of c.dropRequests ?? []) ids.add(String(r.userId));
  }
  const people = await User.find({ _id: { $in: [...ids] } }).select("name").lean();
  const names = new Map(people.map((p) => [String(p._id), p.name]));
  const nameOf = (id: unknown) => names.get(String(id)) ?? "Removed account";

  return classes.map((c) => {
    const ended = c.endsAt < now;
    const started = c.startsAt < now;
    const statusByUser = new Map((c.attendance?.assistants ?? []).map((a) => [String(a.userId), a.status]));
    const coStatus = new Map((c.attendance?.coTeachers ?? []).map((a) => [String(a.userId), a.status]));
    const coIds = (c.coTeacherIds ?? []).filter((t) => !c.teacherId || !t.equals(c.teacherId));
    const flags: CoverageFlag[] = [];
    if (!c.teacherId && !started) flags.push("open");
    if (c.coverageRequest) flags.push("cover");
    if (c.coverageRequest?.urgent) flags.push("urgent");
    if ((c.dropRequests ?? []).length) flags.push("drop");
    const hasPeople = Boolean(c.teacherId) || coIds.length > 0 || (c.assistantIds ?? []).length > 0;
    if (ended && hasPeople && !c.attendance) flags.push("check");
    if (
      c.attendance?.teacher === "no-show" ||
      (c.attendance?.coTeachers ?? []).some((a) => a.status === "no-show") ||
      (c.attendance?.assistants ?? []).some((a) => a.status === "no-show")
    ) {
      flags.push("no-show");
    }
    const item: CoverageItem = {
      _id: String(c._id),
      name: c.name,
      date: c.date,
      startTime: c.startTime,
      endTime: c.endTime,
      startsAt: c.startsAt.toISOString(),
      endsAt: c.endsAt.toISOString(),
      hours: Math.round(((c.endsAt.getTime() - c.startsAt.getTime()) / 3_600_000) * 100) / 100,
      ended,
      teacher: c.teacherId ? { id: String(c.teacherId), name: nameOf(c.teacherId) } : null,
      coTeachers: coIds.map((t) => ({ id: String(t), name: nameOf(t), status: coStatus.get(String(t)) ?? null })),
      coverageRequest: c.coverageRequest
        ? {
            name: nameOf(c.coverageRequest.requestedBy),
            reason: c.coverageRequest.reason ?? "",
            urgent: Boolean(c.coverageRequest.urgent),
            requestedAt: c.coverageRequest.requestedAt.toISOString(),
          }
        : null,
      assistants: (c.assistantIds ?? []).map((a) => ({
        id: String(a),
        name: nameOf(a),
        status: statusByUser.get(String(a)) ?? null,
      })),
      assistantCapacity: c.assistantCapacity ?? opts.assistantsPerClass,
      dropRequests: (c.dropRequests ?? []).map((r) => ({
        userId: String(r.userId),
        name: nameOf(r.userId),
        reason: r.reason ?? "",
        requestedAt: r.requestedAt.toISOString(),
      })),
      attendance: c.attendance
        ? {
            teacher: c.attendance.teacher ?? null,
            actualMinutes: c.attendance.actualMinutes ?? null,
            checkedAt: c.attendance.checkedAt.toISOString(),
            note: c.attendance.note ?? "",
          }
        : null,
      flags,
      status: "",
    };
    item.status = statusFor(item);
    return item;
  });
}

export function summarize(items: CoverageItem[]): CoverageSummary {
  return {
    open: items.filter((i) => i.flags.includes("open")).length,
    cover: items.filter((i) => i.flags.includes("cover")).length,
    drop: items.filter((i) => i.flags.includes("drop")).length,
    check: items.filter((i) => i.flags.includes("check")).length,
  };
}

export function filterCoverage(
  items: CoverageItem[],
  status: "attention" | "open" | "cover" | "drop" | "check" | "all",
  type: "all" | "teach" | "assist",
): CoverageItem[] {
  return items.filter((i) => {
    if (type === "assist" && i.assistants.length === 0 && i.dropRequests.length === 0) return false;
    if (type === "teach" && i.flags.length > 0 && i.flags.every((f) => f === "drop")) return false;
    if (status === "all") return true;
    if (status === "attention") return i.flags.some((f) => f !== "no-show");
    return i.flags.includes(status);
  });
}
