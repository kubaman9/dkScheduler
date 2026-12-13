import mongoose, { Schema, type Model } from "mongoose";

/** Small key/value settings an admin can change from the app. */
const SettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, maxlength: 80 },
    value: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);

export type SettingDoc = { _id: mongoose.Types.ObjectId; key: string; value: unknown };

export const Setting: Model<SettingDoc> =
  (mongoose.models.Setting as Model<SettingDoc>) ?? mongoose.model<SettingDoc>("Setting", SettingSchema);
