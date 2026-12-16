import { ApiError, handle, jsonOk, objectId, parseBody, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { User } from "@/lib/models/User";
import { effectiveRoles, withRole } from "@/lib/roles";
import { userUpdateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * PATCH /api/admin/users/:id — change role, deactivate, fix contact details.
 *
 * Guards against an admin locking everyone out: the last active admin can be
 * neither demoted nor deactivated.
 */
export const PATCH = handle(async (request: Request, context: RouteContext) => {
  const actor = await requireAdmin();
  const { id } = await context.params;
  const body = await parseBody(request, userUpdateSchema);

  const user = await User.findById(objectId(id, "user id"));
  if (!user) throw new ApiError(404, "User not found.");

  const rolesBefore = effectiveRoles(user.role, user.roles);
  const nextMain = body.role ?? user.role;
  const rolesAfter = effectiveRoles(nextMain, body.roles ?? user.roles);
  const losingAdmin =
    rolesBefore.includes("admin") && (!rolesAfter.includes("admin") || body.active === false);

  if (losingAdmin) {
    const otherAdmins = await User.countDocuments({ _id: { $ne: user._id }, active: true, ...withRole("admin") });
    if (otherAdmins === 0) {
      throw new ApiError(409, "This is the last active admin. Promote another admin first.");
    }
    if (String(user._id) === actor.id && body.active === false) {
      throw new ApiError(409, "You cannot deactivate your own account.");
    }
  }

  const before = { roles: rolesBefore, active: user.active, name: user.name };
  if (body.role !== undefined) user.role = body.role;
  if (body.role !== undefined || body.roles !== undefined) {
    user.roles = rolesAfter.filter((r) => r !== user.role);
  }
  if (body.active !== undefined) user.active = body.active;
  if (body.name !== undefined) user.name = body.name;
  if (body.phone !== undefined) user.phone = body.phone;
  await user.save();
  await audit({
    actor,
    action: "user.update",
    target: user,
    before,
    after: { roles: effectiveRoles(user.role, user.roles), active: user.active, name: user.name },
  });

  return jsonOk({
    _id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    roles: effectiveRoles(user.role, user.roles),
    active: user.active,
  });
});
