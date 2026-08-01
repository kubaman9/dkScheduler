import bcrypt from "bcryptjs";
import { handle, jsonOk, parseBody, ApiError } from "@/lib/api";
import { dbConnect } from "@/lib/mongodb";
import { User } from "@/lib/models/User";
import { registerSchema } from "@/lib/validation";

/** Public self-signup. Always creates a `member`; roles are granted by admins. */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, registerSchema);
  await dbConnect();

  const existing = await User.findOne({ email: body.email }).lean();
  if (existing) {
    throw new ApiError(409, "An account with that email already exists.");
  }

  const passwordHash = await bcrypt.hash(body.password, 12);
  const user = await User.create({
    name: body.name,
    email: body.email,
    phone: body.phone ?? "",
    passwordHash,
    role: "member",
  });

  return jsonOk({ id: String(user._id), name: user.name, email: user.email, role: user.role }, 201);
});
