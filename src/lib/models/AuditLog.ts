import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const AUDIT_ACTIONS = [
  "teach.signup",
  "teach.assign",
  "teach.drop",
  "teach.unassign",
  "teach.join",
  "teach.leave",
  "teach.add-extra",
  "teach.remove-extra",
  "coverage.request",
  "coverage.withdraw",
  "coverage.accept",
  "coverage.approve-drop",
  "assist.signup",
  "assist.drop",
  "assist.drop-request",
  "assist.drop-approved",
  "assist.drop-denied",
  "attendance.record",
  "class.create",
  "class.update",
  "class.cancel",
  "class.restore",
  "user.create",
  "user.update",
  "settings.update",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Who changed what and when. Nothing about a shift, booking or attendance is
 * deleted outright; every change leaves a line here with the old and new state.
 */
const AuditLogSchema = new Schema(
  {
    at: { type: Date, default: () => new Date(), index: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    actorName: { type: String, default: "" },
    action: { type: String, enum: AUDIT_ACTIONS, required: true, index: true },
    classId: { type: Schema.Types.ObjectId, ref: "ClassSession", default: null, index: true },
    classLabel: { type: String, default: "" },
    targetUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    targetName: { type: String, default: "" },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, default: "", maxlength: 500 },
  },
  { versionKey: false },
);

export type AuditLogDoc = InferSchemaType<typeof AuditLogSchema> & { _id: mongoose.Types.ObjectId };

export const AuditLog: Model<AuditLogDoc> =
  (mongoose.models.AuditLog as Model<AuditLogDoc>) ?? mongoose.model<AuditLogDoc>("AuditLog", AuditLogSchema);
