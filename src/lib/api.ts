import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Types } from "mongoose";
import type { ZodType } from "zod";
import { authOptions } from "./auth";
import type { UserRole } from "./models/User";
import { hasRole } from "./roles";
import { dbConnect } from "./mongodb";

export type SessionUser = {
  id: string;
  /** Main role, used for labels. */
  role: UserRole;
  /** Every role this login holds. Check permissions against this. */
  roles: UserRole[];
  name?: string | null;
  email?: string | null;
};

export const isAdminUser = (user: { roles: readonly string[] }) => hasRole(user.roles, "admin");

/** Thrown by the helpers below; `handle()` turns it into a JSON response. */
export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function jsonError(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, ...(details ? { details } : {}) }, { status });
}

/**
 * Wraps a route handler so every failure path returns JSON instead of an
 * HTML error page, and unexpected errors never leak stack traces.
 */
export function handle<Args extends unknown[]>(
  fn: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof ApiError) {
        return jsonError(error.status, error.message, error.details);
      }
      // Duplicate key from a unique index — surface as a conflict.
      if (typeof error === "object" && error !== null && (error as { code?: number }).code === 11000) {
        return jsonError(409, "That record already exists.");
      }
      console.error("[api] unhandled error", error);
      return jsonError(500, "Something went wrong. Please try again.");
    }
  };
}

export async function currentUser(): Promise<SessionUser | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    role: session.user.role,
    roles: session.user.roles?.length ? session.user.roles : [session.user.role],
    name: session.user.name,
    email: session.user.email,
  };
}

/** Requires any signed-in user; also opens the DB connection. */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "You must be signed in.");
  await dbConnect();
  return user;
}

export async function requireRole(...roles: UserRole[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!roles.some((role) => user.roles.includes(role))) {
    throw new ApiError(403, "You do not have permission to do that.");
  }
  return user;
}

export const requireAdmin = () => requireRole("admin");
export const requireStaff = () => requireRole("staff", "admin");
/** Anyone with an account: instructors, admins and Masters Club members. */
export const requireMember = () => requireRole("staff", "admin", "masters");

/** Parse + validate a JSON body, returning 400 with field details on failure. */
export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError(400, "Invalid request.", flattenIssues(result.error.issues));
  }
  return result.data;
}

export function parseQuery<T>(request: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  const result = schema.safeParse(params);
  if (!result.success) {
    throw new ApiError(400, "Invalid query parameters.", flattenIssues(result.error.issues));
  }
  return result.data;
}

function flattenIssues(issues: Array<{ path: PropertyKey[]; message: string }>) {
  return issues.map((issue) => ({
    field: issue.path.join(".") || "(root)",
    message: issue.message,
  }));
}

export function objectId(value: string, label = "id"): Types.ObjectId {
  if (!Types.ObjectId.isValid(value)) {
    throw new ApiError(400, `Invalid ${label}.`);
  }
  return new Types.ObjectId(value);
}
