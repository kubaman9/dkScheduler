import { z } from "zod";
import { USER_ROLES } from "./models/User";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Email is required.")
  .max(200)
  .email("Enter a valid email address.");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(200, "Password is too long.");

export const accountSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().max(40).optional().default(""),
});

/** POST /api/admin/users — an admin adds an instructor, a Masters Club member or another admin. */
export const userCreateSchema = accountSchema.extend({
  role: z.enum(USER_ROLES).optional().default("staff"),
  roles: z.array(z.enum(USER_ROLES)).max(3).optional().default([]),
});

export const bootstrapAdminSchema = accountSchema.extend({
  token: z.string().min(1, "Bootstrap token is required."),
});

/** POST /api/classes/:id/teach — staff claim a class; admins may name who teaches. */
export const teachSchema = z.object({
  teacherId: z.string().min(1).optional(),
  /**
   * "lead" replaces the lead instructor (the default); "extra" adds the person
   * alongside whoever already teaches it.
   */
  as: z.enum(["lead", "extra"]).optional(),
});

/** POST /api/classes/:id/assist — Masters Club members assist; admins may name who. */
export const assistSchema = z.object({
  userId: z.string().min(1).optional(),
  reason: z.string().trim().max(500).optional(),
});

/** POST /api/classes/:id/coverage */
export const coverageSchema = z.object({
  action: z.enum(["request", "withdraw", "accept", "approve-drop"]),
  reason: z.string().trim().max(500).optional().default(""),
  urgent: z.boolean().optional().default(false),
});

const attendanceStatus = z.enum(["attended", "no-show", "excused"]);

/** PUT /api/admin/classes/:id/attendance */
export const attendanceSchema = z.object({
  teacher: attendanceStatus.nullable().optional().default(null),
  actualMinutes: z.coerce.number().int().min(0).max(1440).nullable().optional().default(null),
  assistants: z
    .array(z.object({ userId: z.string().min(1), status: attendanceStatus }))
    .max(20)
    .optional()
    .default([]),
  /** The same check for each extra instructor. */
  coTeachers: z
    .array(z.object({ userId: z.string().min(1), status: attendanceStatus }))
    .max(10)
    .optional()
    .default([]),
  note: z.string().trim().max(500).optional().default(""),
});

export const coverageQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  type: z.enum(["all", "teach", "assist"]).optional().default("all"),
  status: z
    .enum(["attention", "open", "cover", "drop", "check", "all"])
    .optional()
    .default("attention"),
  person: z.string().optional(),
});

export const historyQuerySchema = z.object({
  person: z.string().optional(),
  kind: z.enum(["all", "teach", "coverage", "assist", "attendance", "class", "people"]).optional().default("all"),
  limit: z.coerce.number().int().min(1).max(200).optional().default(60),
  before: z.string().optional(),
});

/** PATCH /api/admin/settings */
const wholeNumber = (max: number) =>
  z.coerce.number().int("Use a whole number.").min(0, "Use 0 or more.").max(max, `Use ${max} or fewer.`);

export const settingsUpdateSchema = z
  .object({
    mastersMonthlyAssists: wholeNumber(31).optional(),
    mastersMonthlyMax: wholeNumber(31).optional(),
    instructorDropHours: wholeNumber(336).optional(),
    mastersDropHours: wholeNumber(336).optional(),
    assistantsPerClass: wholeNumber(20).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), { message: "Nothing to update." });

export const mastersQuerySchema = z.object({
  offset: z.coerce.number().int().min(-24).max(1).optional().default(0),
});

export const timesheetQuerySchema = z.object({
  userId: z.string().optional(),
  offset: z.coerce.number().int().min(-52).max(52).optional().default(0),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export const classListQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  days: z.coerce.number().int().min(1).max(120).optional(),
  search: z.string().trim().max(120).optional(),
  includePast: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
});

const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm (24-hour).");

export const classCreateSchema = z.object({
  name: z.string().trim().min(1, "Class name is required.").max(200),
  description: z.string().trim().max(4000).optional().default(""),
  instructor: z.string().trim().max(120).optional().default(""),
  location: z.string().trim().max(200).optional().default(""),
  date: z.iso.date(),
  startTime: timeString,
  endTime: timeString,
  /** Optional staff member to teach it. */
  teacherId: z.string().optional(),
});

export const classUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(4000).optional(),
    instructor: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    cancelled: z.boolean().optional(),
    /** Assistant spots for this class; null goes back to the gym-wide number. */
    assistantCapacity: z.coerce.number().int().min(0).max(20).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const userUpdateSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    /** Extra roles on the same login. */
    roles: z.array(z.enum(USER_ROLES)).max(3).optional(),
    active: z.boolean().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const userListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  role: z.enum(USER_ROLES).optional(),
  active: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
});

export const reportQuerySchema = z.object({
  type: z.enum(["hours", "classes", "masters", "coverage"]).default("hours"),
  preset: z.enum(["pay", "lastpay", "month", "lastmonth", "custom"]).default("pay"),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  format: z.enum(["json", "csv"]).default("json"),
});
