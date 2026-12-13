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

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().max(40).optional().default(""),
});

export const bootstrapAdminSchema = registerSchema.extend({
  token: z.string().min(1, "Bootstrap token is required."),
});

/** POST /api/classes/:id/teach — staff claim a class; admins may name who teaches. */
export const teachSchema = z.object({
  teacherId: z.string().min(1).optional(),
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
  maxCapacity: z.coerce.number().int().min(0).max(1000),
  waitlistEnabled: z.boolean().optional().default(true),
  /** Optional staff member to teach it. */
  teacherId: z.string().optional(),
});

export const classUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(4000).optional(),
    instructor: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    maxCapacity: z.coerce.number().int().min(0).max(1000).optional(),
    waitlistEnabled: z.boolean().optional(),
    cancelled: z.boolean().optional(),
    /** Apply the capacity to every future occurrence with the same name+time. */
    applyToSeries: z.boolean().optional().default(false),
  })
  .refine((value) => Object.keys(value).some((key) => key !== "applyToSeries"), {
    message: "Nothing to update.",
  });

export const signupCreateSchema = z.object({
  classId: z.string().min(1, "classId is required."),
  /** Admin-only: book someone else in. */
  userId: z.string().min(1).optional(),
  overrideCapacity: z.boolean().optional().default(false),
});

export const userUpdateSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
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
