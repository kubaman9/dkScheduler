import type { Types } from "mongoose";
import { AuditLog, type AuditAction } from "./models/AuditLog";
import { formatClockTime } from "./time";

type ClassRef = { _id: Types.ObjectId; name: string; date: string; startTime: string };

export function classLabel(cls: ClassRef): string {
  return `${cls.name}, ${cls.date} ${formatClockTime(cls.startTime)}`;
}

/**
 * Writes one audit line. A failed write is logged but never blocks the change
 * the person made.
 */
export async function audit(entry: {
  actor: { id: string; name?: string | null } | null;
  action: AuditAction;
  cls?: ClassRef | null;
  target?: { _id: Types.ObjectId | string; name: string } | null;
  before?: unknown;
  after?: unknown;
  reason?: string;
}): Promise<void> {
  try {
    await AuditLog.create({
      actorId: entry.actor?.id ?? null,
      actorName: entry.actor?.name ?? "",
      action: entry.action,
      classId: entry.cls?._id ?? null,
      classLabel: entry.cls ? classLabel(entry.cls) : "",
      targetUserId: entry.target?._id ?? null,
      targetName: entry.target?.name ?? "",
      before: entry.before ?? null,
      after: entry.after ?? null,
      reason: entry.reason?.slice(0, 500) ?? "",
    });
  } catch (error) {
    console.error("[audit] could not write", entry.action, error);
  }
}
