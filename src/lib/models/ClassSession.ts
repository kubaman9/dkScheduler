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
    /**
     * Extra instructors teaching alongside the lead. Each one gets the class
     * hours on their own timesheet, just like the lead.
     */
    coTeacherIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [], index: true },
    /** Masters Club members signed up to assist this occurrence. */
    assistantIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [], index: true },
    location: { type: String, default: "", maxlength: 200 },
    /** Assistant spots in this class; null uses the gym-wide rule. */
    assistantCapacity: { type: Number, default: null, min: 0, max: 20 },

    /**
     * The teacher asked for someone to cover. They stay assigned and
     * responsible until another instructor accepts or an admin approves.
     */
    coverageRequest: {
      type: new Schema(
        {
          requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
          requestedAt: { type: Date, required: true },
          reason: { type: String, default: "", maxlength: 500 },
          /** Reported as a late or emergency absence. */
          urgent: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      default: null,
    },
    /** Masters Club members who asked to drop inside the cancellation window. */
    dropRequests: {
      type: [
        new Schema(
          {
            userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
            requestedAt: { type: Date, required: true },
            reason: { type: String, default: "", maxlength: 500 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /**
     * Filled in by an admin after the class. Payroll uses confirmed hours and
     * Masters Club credit needs a confirmed "attended".
     */
    attendance: {
      type: new Schema(
        {
          checkedAt: { type: Date, required: true },
          checkedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
          teacher: { type: String, enum: ["attended", "no-show", "excused", null], default: null },
          /** Minutes actually worked when different from the scheduled length. */
          actualMinutes: { type: Number, default: null, min: 0, max: 1440 },
          /** The same check for each extra instructor. */
          coTeachers: {
            type: [
              new Schema(
                {
                  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
                  status: { type: String, enum: ["attended", "no-show", "excused"], required: true },
                },
                { _id: false },
              ),
            ],
            default: [],
          },
          assistants: {
            type: [
              new Schema(
                {
                  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
                  status: { type: String, enum: ["attended", "no-show", "excused"], required: true },
                },
                { _id: false },
              ),
            ],
            default: [],
          },
          note: { type: String, default: "", maxlength: 500 },
        },
        { _id: false },
      ),
      default: null,
    },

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
ClassSessionSchema.index({ "coverageRequest.requestedAt": 1 }, { sparse: true });

export type ClassSessionDoc = InferSchemaType<typeof ClassSessionSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ClassSession: Model<ClassSessionDoc> =
  (mongoose.models.ClassSession as Model<ClassSessionDoc>) ??
  mongoose.model<ClassSessionDoc>("ClassSession", ClassSessionSchema);
