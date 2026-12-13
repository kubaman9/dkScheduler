import { handle, jsonOk, parseBody, requireAdmin } from "@/lib/api";
import { getMastersRequirement, setMastersRequirement } from "@/lib/masters";
import { settingsUpdateSchema } from "@/lib/validation";

/** GET /api/admin/settings */
export const GET = handle(async () => {
  await requireAdmin();
  return jsonOk({ mastersMonthlyAssists: await getMastersRequirement() });
});

/** PATCH /api/admin/settings — change how many classes Masters Club members assist each month. */
export const PATCH = handle(async (request: Request) => {
  await requireAdmin();
  const body = await parseBody(request, settingsUpdateSchema);
  return jsonOk({ mastersMonthlyAssists: await setMastersRequirement(body.mastersMonthlyAssists) });
});
