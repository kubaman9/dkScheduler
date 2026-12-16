import { handle, jsonOk, parseBody, requireAdmin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { getRules, PROPOSED_RULES, RULE_DEFAULTS, setRules } from "@/lib/rules";
import { settingsUpdateSchema } from "@/lib/validation";

/** GET /api/admin/settings — the scheduling rules, and which are still proposed. */
export const GET = handle(async () => {
  await requireAdmin();
  return jsonOk({ ...(await getRules()), proposed: PROPOSED_RULES, defaults: RULE_DEFAULTS });
});

/** PATCH /api/admin/settings — change one or more scheduling rules. */
export const PATCH = handle(async (request: Request) => {
  const viewer = await requireAdmin();
  const body = await parseBody(request, settingsUpdateSchema);
  const before = await getRules();
  const after = await setRules(body);
  await audit({ actor: viewer, action: "settings.update", before, after });
  return jsonOk({ ...after, proposed: PROPOSED_RULES, defaults: RULE_DEFAULTS });
});
