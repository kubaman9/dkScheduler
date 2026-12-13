/**
 * Central place for reading configuration. Everything is read lazily so that
 * importing a module never throws at build time on Vercel (env vars are only
 * guaranteed to exist at request time).
 */

function str(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function num(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(name: string, fallback = false): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

export const env = {
  get mongodbUri() {
    return str("MONGODB_URI");
  },
  get nextAuthSecret() {
    return str("NEXTAUTH_SECRET");
  },
  get adminBootstrapToken() {
    return str("ADMIN_BOOTSTRAP_TOKEN");
  },
  get cronSecret() {
    return str("CRON_SECRET");
  },
  get gymTimezone() {
    return str("GYM_TIMEZONE", "America/Chicago");
  },
  get defaultClassCapacity() {
    return num("DEFAULT_CLASS_CAPACITY", 20);
  },
  get payPeriodType() {
    const value = str("PAY_PERIOD_TYPE", "biweekly").toLowerCase();
    return value === "weekly" || value === "semimonthly" ? value : "biweekly";
  },
  /** Public live demo: shows demo sign-in buttons and allows the daily demo reset. */
  get demoMode() {
    return bool("NEXT_PUBLIC_DEMO_MODE", false);
  },
  /** DK's public weekly timetable, used by the "Sync from website" action. */
  get websiteScheduleUrl() {
    return str("DK_SCHEDULE_URL", "https://dkfitnessarts.com/schedule/");
  },
  get payPeriodAnchor() {
    return str("PAY_PERIOD_ANCHOR", "2024-01-01");
  },
  zenplanner: {
    get apiBaseUrl() {
      return str("ZENPLANNER_API_BASE_URL");
    },
    get apiToken() {
      return str("ZENPLANNER_API_TOKEN");
    },
    get clientId() {
      return str("ZENPLANNER_CLIENT_ID");
    },
    get clientSecret() {
      return str("ZENPLANNER_CLIENT_SECRET");
    },
    get studioId() {
      return str("ZENPLANNER_STUDIO_ID");
    },
    get siteUrl() {
      return str("ZENPLANNER_SITE_URL", "https://dkfitnessarts.sites.zenplanner.com").replace(/\/+$/, "");
    },
    get scrapeEnabled() {
      return bool("ZENPLANNER_SCRAPE_ENABLED", false);
    },
    get fetchDetails() {
      return bool("ZENPLANNER_FETCH_DETAILS", true);
    },
    get requestDelayMs() {
      return Math.max(0, num("ZENPLANNER_REQUEST_DELAY_MS", 750));
    },
    get maxDetailRequests() {
      return Math.max(0, num("ZENPLANNER_MAX_DETAIL_REQUESTS", 150));
    },
    get monthsAhead() {
      return Math.min(12, Math.max(1, num("ZENPLANNER_MONTHS_AHEAD", 2)));
    },
    get userAgent() {
      return str("ZENPLANNER_USER_AGENT", "DKFitnessArtsSync/1.0");
    },
    /** True when partner API credentials are configured. */
    get hasApiCredentials() {
      return Boolean(str("ZENPLANNER_API_BASE_URL") && (str("ZENPLANNER_API_TOKEN") || (str("ZENPLANNER_CLIENT_ID") && str("ZENPLANNER_CLIENT_SECRET"))));
    },
  },
};
