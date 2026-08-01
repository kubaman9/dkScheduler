import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const SYNC_STATUSES = ["success", "partial", "failed", "skipped"] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

const SyncLogSchema = new Schema(
  {
    ranAt: { type: Date, default: () => new Date(), index: true },
    finishedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0 },
    /** api | scrape | manual-import */
    strategy: { type: String, default: "" },
    trigger: { type: String, enum: ["cron", "admin", "cli"], default: "cron" },
    triggeredBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    status: { type: String, enum: SYNC_STATUSES, required: true },
    classesFound: { type: Number, default: 0 },
    classesCreated: { type: Number, default: 0 },
    classesUpdated: { type: Number, default: 0 },
    classesUnchanged: { type: Number, default: 0 },
    requestCount: { type: Number, default: 0 },
    warnings: { type: [String], default: [] },
    error: { type: String, default: "" },
  },
  { timestamps: true },
);

export type SyncLogDoc = InferSchemaType<typeof SyncLogSchema> & { _id: mongoose.Types.ObjectId };

export const SyncLog: Model<SyncLogDoc> =
  (mongoose.models.SyncLog as Model<SyncLogDoc>) ??
  mongoose.model<SyncLogDoc>("SyncLog", SyncLogSchema);
