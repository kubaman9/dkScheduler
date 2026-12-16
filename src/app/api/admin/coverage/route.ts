import { handle, jsonOk, objectId, parseQuery, requireAdmin } from "@/lib/api";
import { filterCoverage, loadCoverage, summarize } from "@/lib/coverage";
import { env } from "@/lib/env";
import { getRules } from "@/lib/rules";
import { addDaysToDateString, localDateTimeToUtc, toLocalDateString } from "@/lib/time";
import { coverageQuerySchema } from "@/lib/validation";

/**
 * GET /api/admin/coverage — teaching shifts and Masters Club slots in one
 * list, with what needs an admin: open shifts, cover requests, late drops and
 * attendance checks. Defaults to the past week through the next two.
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin();
  const query = parseQuery(request, coverageQuerySchema);
  const tz = env.gymTimezone;
  const today = toLocalDateString(new Date(), tz);
  const from = query.from ?? addDaysToDateString(today, -7);
  const to = query.to ?? addDaysToDateString(today, 14);
  const rules = await getRules();
  const items = await loadCoverage({
    start: localDateTimeToUtc(from, "00:00", tz),
    endExclusive: localDateTimeToUtc(addDaysToDateString(to < from ? from : to, 1), "00:00", tz),
    person: query.person ? objectId(query.person, "person") : undefined,
    assistantsPerClass: rules.assistantsPerClass,
  });
  return jsonOk({
    from,
    to,
    summary: summarize(items),
    items: filterCoverage(items, query.status, query.type),
  });
});
