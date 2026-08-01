import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const SIGNUP_STATUSES = ["booked", "waitlisted", "cancelled"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

const SignupSchema = new Schema(
  {
    classId: { type: Schema.Types.ObjectId, ref: "ClassSession", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: { type: String, enum: SIGNUP_STATUSES, default: "booked", index: true },
    /** Set when an admin books someone in over capacity. */
    overrideCapacity: { type: Boolean, default: false },
    bookedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    promotedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// A member may hold at most one live signup per class, but may re-book after
// cancelling — hence the partial unique index rather than a plain one.
SignupSchema.index(
  { classId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ["booked", "waitlisted"] } },
  },
);
// Waitlist promotion order.
SignupSchema.index({ classId: 1, status: 1, createdAt: 1 });

export type SignupDoc = InferSchemaType<typeof SignupSchema> & { _id: mongoose.Types.ObjectId };

export const Signup: Model<SignupDoc> =
  (mongoose.models.Signup as Model<SignupDoc>) ?? mongoose.model<SignupDoc>("Signup", SignupSchema);
