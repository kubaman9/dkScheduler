import { z } from "zod";
import { ApiError, handle, isAdminUser, jsonOk, objectId, parseBody, requireAdmin, requireMember } from "@/lib/api";
import { audit } from "@/lib/audit";
import { assertNoClash } from "@/lib/conflicts";
import { monthRange } from "@/lib/masters";
import { ClassSession } from "@/lib/models/ClassSession";
import { User } from "@/lib/models/User";
import { hasRole, withRole } from "@/lib/roles";
import { getRules, insideWindow } from "@/lib/rules";
import { assistSchema } from "@/lib/validation";

type Context = { params: Promise<{ id: string }> };

const CLASS_FIELDS = "name date startTime cancelled startsAt endsAt assistantIds assistantCapacity dropRequests";

async function readBody(request: Request): Promise<{ userId?: string; reason?: string }> {
  const hasBody = (request.headers.get("content-length") ?? "0") !== "0" || request.headers.has("content-type");
  return hasBody ? parseBody(request, assistSchema) : {};
}

/**
 * Masters Club members sign themselves up to assist an upcoming class.
 * Admins pass `userId` to add any active Masters Club member, past or upcoming.
 */
async function resolveTarget(viewer: { id: string; roles: string[] }, userId?: string) {
  const forOther = Boolean(userId && userId !== viewer.id);
  if (forOther && !isAdminUser(viewer)) {
    throw new ApiError(403, "Only admins can sign up someone else.");
  }
  if (!forOther && !hasRole(viewer.roles, "masters")) {
    throw new ApiError(403, "Only Masters Club members assist classes.");
  }
  const targetId = objectId(userId ?? viewer.id, "userId");
  const member = await User.findOne({ _id: targetId, active: true, ...withRole("masters") })
    .select("name")
    .lean();
  if (!member) throw new ApiError(400, "That person isn't an active Masters Club member.");
  return { member, forOther };
}

/** POST /api/classes/:id/assist — sign up to assist. */
export const POST = handle(async (request: Request, context: Context) => {
  const viewer = await requireMember();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const body = await readBody(request);
  const { member, forOther } = await resolveTarget(viewer, body.userId);
  const admin = isAdminUser(viewer);
  const rules = await getRules();

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (existing.cancelled) throw new ApiError(409, "That class is cancelled.");
  if ((existing.assistantIds ?? []).some((a) => a.equals(member._id))) {
    return jsonOk({ _id: id, assisting: true });
  }
  if (!admin && existing.endsAt < new Date()) {
    throw new ApiError(409, "That class is already over.");
  }
  await assertNoClash(member._id, member.name, existing, !forOther);

  // Optional monthly cap (the doc proposes 4, not confirmed); admins can go over it.
  if (rules.mastersMonthlyMax > 0 && !admin) {
    const month = monthRange(existing.startsAt);
    const count = await ClassSession.countDocuments({
      assistantIds: member._id,
      cancelled: { $ne: true },
      startsAt: { $gte: month.start, $lt: month.endExclusive },
    });
    if (count >= rules.mastersMonthlyMax) {
      throw new ApiError(409, `You're already signed up for ${count} classes in ${month.label}, the most allowed.`);
    }
  }

  const capacity = existing.assistantCapacity ?? rules.assistantsPerClass;
  if (capacity <= 0) throw new ApiError(409, "That class doesn't take assistants.");
  // Atomic: only add while there is still a spot, so two people can't take the last one.
  const updated = await ClassSession.findOneAndUpdate(
    {
      _id: classId,
      cancelled: { $ne: true },
      [`assistantIds.${capacity - 1}`]: { $exists: false },
    },
    { $addToSet: { assistantIds: member._id } },
    { new: true },
  ).lean();
  if (!updated) throw new ApiError(409, "That class already has enough assistants.");
  await audit({
    actor: viewer,
    action: "assist.signup",
    cls: existing,
    target: member,
    before: { assistants: existing.assistantIds?.length ?? 0 },
    after: { assistants: updated.assistantIds?.length ?? 0 },
  });
  return jsonOk({ _id: id, assisting: true, name: member.name });
});

/**
 * DELETE /api/classes/:id/assist — stop assisting (the member, or an admin with ?userId=).
 * Inside the cancellation window a member's drop becomes a request that an
 * admin approves; they stay signed up until then.
 */
export const DELETE = handle(async (request: Request, context: Context) => {
  const viewer = await requireMember();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const params = new URL(request.url).searchParams;
  const userId = params.get("userId") ?? undefined;
  const reason = (params.get("reason") ?? "").slice(0, 500);
  const { member } = await resolveTarget(viewer, userId);
  const admin = isAdminUser(viewer);

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (!(existing.assistantIds ?? []).some((a) => a.equals(member._id))) {
    return jsonOk({ _id: id, assisting: false });
  }
  if (!admin) {
    if (existing.endsAt < new Date()) throw new ApiError(409, "That class is already over.");
    const rules = await getRules();
    if (insideWindow(existing.startsAt, rules.mastersDropHours)) {
      const already = (existing.dropRequests ?? []).some((r) => r.userId.equals(member._id));
      if (!already) {
        await ClassSession.updateOne(
          { _id: classId },
          { $push: { dropRequests: { userId: member._id, requestedAt: new Date(), reason } } },
        );
        await audit({ actor: viewer, action: "assist.drop-request", cls: existing, target: member, reason });
      }
      return jsonOk({ _id: id, assisting: true, dropPending: true, windowHours: rules.mastersDropHours });
    }
  }
  await ClassSession.updateOne(
    { _id: classId },
    { $pull: { assistantIds: member._id, dropRequests: { userId: member._id } } },
  );
  await audit({ actor: viewer, action: "assist.drop", cls: existing, target: member, reason });
  return jsonOk({ _id: id, assisting: false });
});

const decisionSchema = z.object({
  userId: z.string().min(1),
  decision: z.enum(["approve", "deny"]),
});

/** PATCH /api/classes/:id/assist — an admin approves or turns down a late drop. */
export const PATCH = handle(async (request: Request, context: Context) => {
  const viewer = await requireAdmin();
  const { id } = await context.params;
  const classId = objectId(id, "class id");
  const body = await parseBody(request, decisionSchema);
  const userId = objectId(body.userId, "userId");

  const existing = await ClassSession.findById(classId).select(CLASS_FIELDS).lean();
  if (!existing) throw new ApiError(404, "Class not found.");
  if (!(existing.dropRequests ?? []).some((r) => r.userId.equals(userId))) {
    throw new ApiError(409, "That drop request was already handled.");
  }
  const member = await User.findById(userId).select("name").lean();
  const update =
    body.decision === "approve"
      ? { $pull: { assistantIds: userId, dropRequests: { userId } } }
      : { $pull: { dropRequests: { userId } } };
  await ClassSession.updateOne({ _id: classId }, update);
  await audit({
    actor: viewer,
    action: body.decision === "approve" ? "assist.drop-approved" : "assist.drop-denied",
    cls: existing,
    target: member ? { _id: userId, name: member.name } : null,
  });
  return jsonOk({ _id: id, decision: body.decision });
});
