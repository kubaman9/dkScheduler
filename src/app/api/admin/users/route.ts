import bcrypt from "bcryptjs";
import { ApiError, handle, jsonOk, parseBody, parseQuery, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { User } from "@/lib/models/User";
import { effectiveRoles, withRole } from "@/lib/roles";
import { userCreateSchema, userListQuerySchema } from "@/lib/validation";

/** GET /api/admin/users — user directory with role/active filters. */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  const query = parseQuery(request, userListQuerySchema);

  const filter: Record<string, unknown> = {};
  const and: Array<Record<string, unknown>> = [];
  if (query.role) and.push(withRole(query.role));
  if (query.active) filter.active = query.active === "true";
  if (query.search) {
    const pattern = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    and.push({ $or: [{ name: { $regex: pattern, $options: "i" } }, { email: { $regex: pattern, $options: "i" } }] });
  }
  if (and.length) filter.$and = and;

  const users = await User.find(filter).sort({ name: 1 }).limit(query.limit).lean();

  return jsonOk({
    users: users.map((user) => ({
      _id: String(user._id),
      name: user.name,
      email: user.email,
      phone: user.phone ?? "",
      role: user.role,
      roles: effectiveRoles(user.role, user.roles),
      active: user.active,
      createdAt: user.createdAt,
    })),
  });
});

/**
 * POST /api/admin/users — add an instructor (or another admin).
 * There is no public sign-up; admins create every account and share the
 * starting password with the instructor themselves.
 */
export const POST = handle(async (request: Request) => {
  const viewer = await requireAdmin();
  const body = await parseBody(request, userCreateSchema);

  const existing = await User.findOne({ email: body.email }).select("_id").lean();
  if (existing) throw new ApiError(409, "Someone already has an account with that email.");

  const user = await User.create({
    name: body.name,
    email: body.email,
    phone: body.phone,
    role: body.role,
    roles: effectiveRoles(body.role, body.roles).filter((r) => r !== body.role),
    passwordHash: await bcrypt.hash(body.password, 12),
  });
  await audit({
    actor: viewer,
    action: "user.create",
    target: user,
    after: { roles: effectiveRoles(user.role, user.roles) },
  });

  return jsonOk({ _id: String(user._id), name: user.name, email: user.email, role: user.role }, 201);
});
