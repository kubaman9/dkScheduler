/** Shape every source (partner API, scraper, manual import) normalises to. */
export type NormalizedClass = {
  /** Stable id used for upserts. ZenPlanner appointment GUID when available. */
  sourceId: string;
  name: string;
  description?: string;
  instructor?: string;
  location?: string;
  /** Gym-local `YYYY-MM-DD`. */
  date: string;
  /** Gym-local `HH:mm`, 24-hour. */
  startTime: string;
  endTime: string;
  /** Capacity reported by the source, if any. */
  capacity?: number | null;
  sourceUrl?: string;
  cancelled?: boolean;
};

export type FetchStats = {
  requestCount: number;
  warnings: string[];
};

export type SyncResult = {
  status: "success" | "partial" | "failed" | "skipped";
  strategy: "zenplanner-api" | "zenplanner-scrape" | "website" | "none";
  classesFound: number;
  created: number;
  updated: number;
  unchanged: number;
  requestCount: number;
  warnings: string[];
  error?: string;
  durationMs: number;
};
