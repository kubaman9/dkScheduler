import type { Types } from "mongoose";
import { Punch } from "./models/Punch";

/** The most recent non-deleted punch — tells us whether a shift is open. */
export async function latestPunch(userId: Types.ObjectId) {
  return Punch.findOne({ userId, deletedAt: null }).sort({ timestamp: -1, createdAt: -1 });
}
