import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * "staff" is shown as Instructor, "masters" as Masters Club. Masters Club
 * members assist classes (a set number each month) and aren't paid by the hour.
 */
import { USER_ROLES, type UserRole } from "../roles";

export { USER_ROLES };
export type { UserRole };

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
    /** Extra roles on the same login, e.g. an instructor who is also in the Masters Club. */
    roles: { type: [{ type: String, enum: USER_ROLES }], default: [], index: true },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

export type UserDoc = InferSchemaType<typeof UserSchema> & { _id: mongoose.Types.ObjectId };

export const User: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc>) ?? mongoose.model<UserDoc>("User", UserSchema);
