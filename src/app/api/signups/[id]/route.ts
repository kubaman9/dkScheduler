import { handle, jsonOk, objectId, requireUser } from "@/lib/api";
import { cancelSignup } from "@/lib/bookings";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * DELETE /api/signups/:id — cancel a reservation.
 * Members may cancel their own; admins may cancel anyone's. Freeing a booked
 * spot promotes the next person off the waitlist.
 */
export const DELETE = handle(async (_request: Request, context: RouteContext) => {
  const actor = await requireUser();
  const { id } = await context.params;

  const result = await cancelSignup({
    signupId: objectId(id, "signup id"),
    actorId: objectId(actor.id, "actor"),
    requesterId: objectId(actor.id, "actor"),
    isAdmin: actor.role === "admin",
  });

  return jsonOk({ cancelled: true, promotedFromWaitlist: result.promoted });
});
