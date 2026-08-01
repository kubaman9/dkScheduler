import { handle, jsonOk, parseQuery, requireAdmin } from "@/lib/api";
import { User } from "@/lib/models/User";
import { userListQuerySchema } from "@/lib/validation";

/** GET /api/admin/users — user directory with role/active filters. */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  const query = parseQuery(request, userListQuerySchema);

  const filter: Record<string, unknown> = {};
  if (query.role) filter.role = query.role;
  if (query.active) filter.active = query.active === "true";
  if (query.search) {
    const pattern = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [{ name: { $regex: pattern, $options: "i" } }, { email: { $regex: pattern, $options: "i" } }];
  }

  const users = await User.find(filter).sort({ name: 1 }).limit(query.limit).lean();

  return jsonOk({
    users: users.map((user) => ({
      _id: String(user._id),
      name: user.name,
      email: user.email,
      phone: user.phone ?? "",
      role: user.role,
      active: user.active,
      createdAt: user.createdAt,
    })),
  });
});
