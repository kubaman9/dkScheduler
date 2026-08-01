import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const PUNCH_TYPES = ["in", "out"] as const;
export type PunchType = (typeof PUNCH_TYPES)[number];

/**
 * One row per punch (not per shift). Shifts are derived by pairing an `in`
 * with the next `out` for the same user — see `lib/timesheets.ts`.
 *
 * Admin edits never overwrite history: the original timestamp is kept and
 * every change is appended to `edits`. Deletes are soft for the same reason.
 */
const PunchEditSchema = new Schema(
  {
    field: { type: String, required: true },
    from: { type: String, default: "" },
    to: { type: String, default: "" },
    reason: { type: String, default: "", maxlength: 500 },
    editedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    editedByName: { type: String, default: "" },
    editedAt: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

const PunchSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: PUNCH_TYPES, required: true },
    timestamp: { type: Date, required: true },
    /** Free-text location label, or a geolocation fix when the browser allows it. */
    location: { type: String, default: "", maxlength: 200 },
    coordinates: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      accuracy: { type: Number, default: null },
    },
    note: { type: String, default: "", maxlength: 500 },
    source: { type: String, enum: ["web", "admin"], default: "web" },
    originalTimestamp: { type: Date, default: null },
    editedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    editedAt: { type: Date, default: null },
    edits: { type: [PunchEditSchema], default: [] },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

PunchSchema.index({ userId: 1, timestamp: -1 });
PunchSchema.index({ timestamp: -1 });

export type PunchDoc = InferSchemaType<typeof PunchSchema> & { _id: mongoose.Types.ObjectId };

export const Punch: Model<PunchDoc> =
  (mongoose.models.Punch as Model<PunchDoc>) ?? mongoose.model<PunchDoc>("Punch", PunchSchema);
