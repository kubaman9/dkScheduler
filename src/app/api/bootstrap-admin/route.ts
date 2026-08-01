import bcrypt from "bcryptjs";
import { timingSafeEqual } from "node:crypto";
import { ApiError, handle, jsonOk, parseBody } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { User } from "@/lib/models/User";
import { bootstrapAdminSchema } from "@/lib/validation";
import { env } from "@/lib/env";

function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Creates the very first admin (or promotes an existing account to admin).
 *
 * Guarded three ways: the route 404s once any admin exists, it requires
 * `ADMIN_BOOTSTRAP_TOKEN` to be set, and the token is compared in constant
 * time. `npm run seed:admin` is the offline equivalent.
 */
export const GET = handle(async () => {
  await dbConnect();
  const adminCount = await User.countDocuments({ role: "admin" });
  return jsonOk({
    available: adminCount === 0 && Boolean(env.adminBootstrapToken),
    adminExists: adminCount > 0,
    tokenConfigured: Boolean(env.adminBootstrapToken),
  });
});

export const POST = handle(async (request: Request) => {
  const expected = env.adminBootstrapToken;
  if (!expected) {
    throw new ApiError(404, "Admin bootstrap is not enabled.");
  }

  const body = await parseBody(request, bootstrapAdminSchema);
  await dbConnect();

  const adminCount = await User.countDocuments({ role: "admin" });
  if (adminCount > 0) {
    throw new ApiError(409, "An admin account already exists. Ask an admin to grant your role.");
  }

  if (!tokenMatches(body.token, expected)) {
    throw new ApiError(403, "Invalid bootstrap token.");
  }

  const existing = await User.findOne({ email: body.email });
  if (existing) {
    existing.role = "admin";
    existing.active = true;
    await existing.save();
    return jsonOk({ id: String(existing._id), email: existing.email, role: existing.role, promoted: true });
  }

  const user = await User.create({
    name: body.name,
    email: body.email,
    phone: body.phone ?? "",
    passwordHash: await bcrypt.hash(body.password, 12),
    role: "admin",
  });

  return jsonOk({ id: String(user._id), email: user.email, role: user.role, promoted: false }, 201);
});
