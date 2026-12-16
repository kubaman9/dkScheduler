/**
 * Roles, kept free of database imports so the edge middleware and client
 * components can use them too.
 *
 * Every account has one main `role` (what the app calls them first) and may
 * hold more in `roles`. Someone can be an instructor and a Masters Club member
 * on one login, for example.
 */
export const USER_ROLES = ["staff", "admin", "masters"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ROLE_NAMES: Record<UserRole, string> = {
  staff: "Instructor",
  admin: "Admin",
  masters: "Masters Club",
};

/** Main role first, then any extra roles, without repeats. */
export function effectiveRoles(role?: string | null, extra?: readonly string[] | null): UserRole[] {
  const all = [role, ...(extra ?? [])].filter((r): r is UserRole =>
    (USER_ROLES as readonly string[]).includes(String(r)),
  );
  return [...new Set(all)];
}

export function hasRole(roles: readonly string[] | null | undefined, role: UserRole): boolean {
  return Boolean(roles?.includes(role));
}

/** Instructors and admins teach classes and get paid hours. */
export function canTeach(roles: readonly string[] | null | undefined): boolean {
  return hasRole(roles, "staff") || hasRole(roles, "admin");
}

export function canAssist(roles: readonly string[] | null | undefined): boolean {
  return hasRole(roles, "masters");
}

/** Mongo filter for "holds this role", as the main role or an extra one. */
export function withRole(...roles: UserRole[]): Record<string, unknown> {
  return { $or: [{ role: { $in: roles } }, { roles: { $in: roles } }] };
}
