import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const CLASS_SOURCES = ["zenplanner-api", "zenplanner-scrape", "website", "manual"] as const;
export type ClassSource = (typeof CLASS_SOURCES)[number];

/**
 * A single class *occurrence* (one date + time), not a recurring template.
 * `sourceId` is stable across syncs: ZenPlanner's appointment GUID when we
 * have it, otherwise a hash of name + start instant (see zenplanner/ids.ts).
 */
const ClassSessionSchema = new Schema(
  {
    sourceId: { type: String, required: true, unique: true },
    source: { type: String, enum: CLASS_SOURCES, default: "zenplanner-scrape" },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", maxlength: 4000 },
    instructor: { type: String, default: "", maxlength: 120 },
    /**
     * The staff member signed up to teach this occurrence. Their hours come
     * from the classes they teach, so there is no separate time clock.
     */
    teacherId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    /** Masters Club members signed up to assist this occurrence. */
    assistantIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [], index: true },
    location: { type: String, default: "", maxlength: 200 },

    /** Absolute instant the class starts (UTC). Drives every query. */
    startsAt: { type: Date, required: true, index: true },
    endsAt: { type: Date, required: true },
    /** Wall-clock helpers in the gym's timezone, kept for display + grouping. */
    date: { type: String, required: true }, // YYYY-MM-DD
    startTime: { type: String, required: true }, // HH:mm (24h)
    endTime: { type: String, required: true }, // HH:mm (24h)
    dayOfWeek: { type: Number, required: true, min: 0, max: 6 }, // 0 = Sunday
    timezone: { type: String, required: true },

    /** Capacity actually enforced at booking time. */
    maxCapacity: { type: Number, required: true, min: 0, default: 20 },
    /** Capacity reported by ZenPlanner, when it reports one. */
    sourceCapacity: { type: Number, default: null },
    /** When true, syncs never touch maxCapacity — an admin owns this number. */
    capacityOverridden: { type: Boolean, default: false },
    /** When true, syncs never touch the descriptive fields either. */
    detailsOverridden: { type: Boolean, default: false },

    waitlistEnabled: { type: Boolean, default: true },
    cancelled: { type: Boolean, default: false },
    /** Set when a class disappears from the source calendar. */
    lastSeenAt: { type: Date, default: () => new Date() },
    lastSyncedAt: { type: Date, default: () => new Date() },
    sourceUrl: { type: String, default: "" },
  },
  { timestamps: true },
);

ClassSessionSchema.index({ startsAt: 1, name: 1 });
ClassSessionSchema.index({ date: 1 });

export type ClassSessionDoc = InferSchemaType<typeof ClassSessionSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ClassSession: Model<ClassSessionDoc> =
  (mongoose.models.ClassSession as Model<ClassSessionDoc>) ??
  mongoose.model<ClassSessionDoc>("ClassSession", ClassSessionSchema);
