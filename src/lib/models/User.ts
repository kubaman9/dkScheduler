import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * "staff" is shown as Instructor, "masters" as Masters Club. Masters Club
 * members assist classes (a set number each month) and aren't paid by the hour.
 */
export const USER_ROLES = ["staff", "admin", "masters"] as const;
export type UserRole = (typeof USER_ROLES)[number];

const UserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 200,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, default: "staff", index: true },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

export type UserDoc = InferSchemaType<typeof UserSchema> & { _id: mongoose.Types.ObjectId };

export const User: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc>) ?? mongoose.model<UserDoc>("User", UserSchema);
