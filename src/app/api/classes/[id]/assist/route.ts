import { ApiError, handle, jsonOk, objectId, parseBody, requireMember } from "@/lib/api";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { MAX_ASSISTANTS_PER_CLASS } from "@/lib/masters";
import { assistSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

async function readBody(request: Request): Promise<{ userId?: string }> {
  const hasBody = (request.headers.get("content-length") ?? "0") !== "0" || request.headers.has("content-type");
  return hasBody ? parseBody(request, assistSchema) : {};
}

/**
 * Masters Club members sign themselves up to assist an upcoming class.
 * Admins pass `userId` to add any active Masters Club member, past or upcoming.
 */
async function resolveTarget(viewer: { id: string; role: string }, userId?: string) {
  const forOther = userId && userId !== viewer.id;
  if (forOther && viewer.role !== "admin") {
    throw new ApiError(403, "Only admins can sign up someone else.");
  }
  if (!forOther && viewer.role !== "masters") {
    throw new ApiError(403, "Only Masters Club members assist classes.");
  }
  const targetId = objectId(userId ?? viewer.id, "userId");
  const member = await User.findOne({ _id: targetId, role: "masters", active: true }).select("name").lean();
  if (!member) throw new ApiError(400, "That person isn't an active Masters Club member.");
  return member;
}

/** POST /api/classes/:id/assist — sign up to assist. */
export const POST = handle(async (request: Request, context: Context) => {
  const viewer = await requireMember();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const body = await readBody(request);
  const member = await resolveTarget(viewer, body.userId);

  const existing = await ClassSession.findById(classId).select("cancelled endsAt assistantIds").lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (existing.cancelled) throw new ApiError(409, "That class is cancelled.");
  if ((existing.assistantIds ?? []).some((a) => a.equals(member._id))) {
    return jsonOk({ _id: id, assisting: true });
  }
  if (viewer.role !== "admin" && existing.endsAt < new Date()) {
    throw new ApiError(409, "That class is already over.");
  }

  // Atomic: only add while there is still a spot.
  const updated = await ClassSession.findOneAndUpdate(
    {
      _id: classId,
      cancelled: { $ne: true },
      [`assistantIds.${MAX_ASSISTANTS_PER_CLASS - 1}`]: { $exists: false },
    },
    { $addToSet: { assistantIds: member._id } },
    { new: true },
  ).lean();
  if (!updated) throw new ApiError(409, "That class already has enough assistants.");
  return jsonOk({ _id: id, assisting: true, name: member.name });
});

/** DELETE /api/classes/:id/assist — stop assisting (the member, or an admin with ?userId=). */
export const DELETE = handle(async (request: Request, context: Context) => {
  const viewer = await requireMember();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const userId = new URL(request.url).searchParams.get("userId") ?? undefined;
  const member = await resolveTarget(viewer, userId);

  const existing = await ClassSession.findById(classId).select("endsAt").lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (viewer.role !== "admin" && existing.endsAt < new Date()) {
    throw new ApiError(409, "That class is already over.");
  }
  await ClassSession.updateOne({ _id: classId }, { $pull: { assistantIds: member._id } });
  return jsonOk({ _id: id, assisting: false });
});
