import { handle, jsonOk, requireStaff } from "@/lib/api";
import { User } from "@/lib/models/User";
import { withRole } from "@/lib/roles";

/** GET /api/instructors — active staff and admins who can teach (for assign menus). */
export const GET = handle(async () => {
  await requireStaff();
  const users = await User.find({ active: true, ...withRole("staff", "admin") })
    .select("name role")
    .sort({ name: 1 })
    .limit(500)
    .lean();
  return jsonOk({ instructors: users.map((u) => ({ id: String(u._id), name: u.name, role: u.role })) });
});
