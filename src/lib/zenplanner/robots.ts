/**
 * Minimal robots.txt parser — enough to answer "is this path allowed for our
 * user agent?" for the one host we talk to.
 *
 * Why this exists: dkfitnessarts.sites.zenplanner.com currently serves
 *
 *     User-agent: *
 *     Disallow: /calendar.cfm
 *
 * so an unattended crawler must not fetch the calendar. The gym owns that site
 * and its data, so the gym can authorise our sync explicitly
 * (`ZENPLANNER_SCRAPE_ENABLED=true`); absent that authorisation we refuse.
 */

export type RobotsRules = {
  allow: string[];
  disallow: string[];
  crawlDelaySeconds: number | null;
};

/** Parse robots.txt, keeping the group that applies to `userAgent`. */
export function parseRobotsTxt(text: string, userAgent: string): RobotsRules {
  const agent = userAgent.toLowerCase();
  const groups: Array<{ agents: string[]; allow: string[]; disallow: string[]; delay: number | null }> = [];
  let current: (typeof groups)[number] | null = null;
  let lastLineWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (field === "user-agent") {
      if (!current || !lastLineWasAgent) {
        current = { agents: [], allow: [], disallow: [], delay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastLineWasAgent = true;
      continue;
    }

    lastLineWasAgent = false;
    if (!current) continue;
    if (field === "allow" && value) current.allow.push(value);
    else if (field === "disallow") current.disallow.push(value);
    else if (field === "crawl-delay") {
      const delay = Number(value);
      if (Number.isFinite(delay)) current.delay = delay;
    }
  }

  // Most specific match wins: our own token beats the `*` group.
  const named = groups.find((group) => group.agents.some((candidate) => candidate !== "*" && agent.includes(candidate)));
  const wildcard = groups.find((group) => group.agents.includes("*"));
  const selected = named ?? wildcard;

  return {
    allow: selected?.allow ?? [],
    disallow: selected?.disallow ?? [],
    crawlDelaySeconds: selected?.delay ?? null,
  };
}

function patternLength(pattern: string): number {
  return pattern.replace(/\*/g, "").length;
}

function matches(pattern: string, path: string): boolean {
  if (pattern === "") return false;
  const endAnchored = pattern.endsWith("$");
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const regex = new RegExp(`^${escaped}${endAnchored ? "$" : ""}`);
  return regex.test(path);
}

/** Standard longest-match-wins evaluation, Allow winning ties. */
export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  let bestAllow = -1;
  let bestDisallow = -1;

  for (const pattern of rules.allow) {
    if (matches(pattern, path)) bestAllow = Math.max(bestAllow, patternLength(pattern));
  }
  for (const pattern of rules.disallow) {
    if (matches(pattern, path)) bestDisallow = Math.max(bestDisallow, patternLength(pattern));
  }

  if (bestDisallow === -1) return true;
  return bestAllow >= bestDisallow;
}

const cache = new Map<string, { rules: RobotsRules; fetchedAt: number }>();
const CACHE_TTL_MS = 60 * 60 * 1000;

export async function fetchRobots(siteUrl: string, userAgent: string): Promise<RobotsRules> {
  const key = `${siteUrl}::${userAgent}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.rules;

  let rules: RobotsRules = { allow: [], disallow: [], crawlDelaySeconds: null };
  try {
    const response = await fetch(`${siteUrl}/robots.txt`, {
      headers: { "user-agent": userAgent },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    // A 404 means "no restrictions"; anything else we treat as empty rules too,
    // but the caller's explicit-authorisation gate still applies.
    if (response.ok) {
      rules = parseRobotsTxt(await response.text(), userAgent);
    }
  } catch {
    // Network failure: fall through with empty rules.
  }

  cache.set(key, { rules, fetchedAt: Date.now() });
  return rules;
}
