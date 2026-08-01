"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type SyncConfig = {
  strategy: string;
  apiConfigured: boolean;
  scrapeEnabled: boolean;
  siteUrl: string;
  monthsAhead: number;
  fetchDetails: boolean;
  timezone: string;
  cronConfigured: boolean;
};

type SyncLogRow = {
  _id: string;
  ranAt: string;
  finishedAt: string | null;
  durationMs: number;
  status: "success" | "partial" | "failed" | "skipped";
  strategy: string;
  trigger: string;
  classesFound: number;
  classesCreated: number;
  classesUpdated: number;
  classesUnchanged: number;
  requestCount: number;
  warnings: string[];
  error: string;
};

const STATUS_STYLES: Record<SyncLogRow["status"], string> = {
  success: "bg-emerald-100 text-emerald-800",
  partial: "bg-amber-100 text-amber-800",
  failed: "bg-brand-100 text-brand-700",
  skipped: "bg-slate-100 text-ink-500",
};

export default function AdminSyncPage() {
  const [config, setConfig] = useState<SyncConfig | null>(null);
  const [logs, setLogs] = useState<SyncLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ config: SyncConfig; logs: SyncLogRow[] }>("/api/admin/sync");
      setConfig(data.config);
      setLogs(data.logs);
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runNow() {
    setRunning(true);
    setNotice("");
    setError("");
    try {
      const result = await api<{ status: string; classesFound: number; created: number; updated: number; error?: string }>(
        "/api/admin/sync",
        { method: "POST" },
      );
      setNotice(
        `Sync ${result.status}: ${result.classesFound} classes found, ${result.created} new, ${result.updated} updated.` +
          (result.error ? ` ${result.error}` : ""),
      );
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Schedule sync</h2>
          <p className="text-sm text-ink-500">Pull the latest classes from ZenPlanner and review past runs.</p>
        </div>
        <button type="button" className="btn btn-primary" disabled={running} onClick={runNow}>
          {running ? "Syncing…" : "Run sync now"}
        </button>
      </header>

      {notice ? <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}

      {config ? (
        <section className="card space-y-2 p-5 text-sm">
          <h3 className="font-bold">Configuration</h3>
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <Row label="Active source" value={config.apiConfigured ? "Daxko partner API" : "Public site scraper"} />
            <Row label="Site" value={config.siteUrl} />
            <Row label="Window" value={`${config.monthsAhead} month(s) ahead`} />
            <Row label="Detail pages" value={config.fetchDetails ? "fetched" : "skipped"} />
            <Row label="Timezone" value={config.timezone} />
            <Row label="Cron secret" value={config.cronConfigured ? "configured" : "not set"} />
          </dl>

          {!config.apiConfigured && !config.scrapeEnabled ? (
            <p className="rounded-lg bg-amber-50 px-4 py-3 text-amber-900">
              Sync is currently inactive. The ZenPlanner site&apos;s robots.txt disallows <code>/calendar.cfm</code>, so
              the scraper only runs with the gym&apos;s explicit authorisation. Either add partner API credentials
              (preferred) or set <code>ZENPLANNER_SCRAPE_ENABLED=true</code>.
            </p>
          ) : null}
          {!config.apiConfigured && config.scrapeEnabled ? (
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-ink-700">
              Running in scraper mode with site-owner authorisation. Requests are serialised and throttled. Switch to
              partner API credentials when the gym has them — a website redesign breaks scraping, not the API.
            </p>
          ) : null}
        </section>
      ) : null}

      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      <section className="space-y-3">
        <h3 className="font-bold">Recent runs</h3>
        {logs.length === 0 && !loading ? (
          <div className="card p-5 text-sm text-ink-500">No sync has run yet.</div>
        ) : null}
        {logs.map((log) => (
          <article key={log._id} className="card p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`badge ${STATUS_STYLES[log.status]}`}>{log.status}</span>
                <strong>{new Date(log.ranAt).toLocaleString()}</strong>
                <span className="text-ink-500">
                  {log.trigger} · {log.strategy}
                </span>
              </div>
              <span className="text-ink-500">
                {log.classesFound} found · {log.classesCreated} new · {log.classesUpdated} updated ·{" "}
                {log.requestCount} request(s) · {(log.durationMs / 1000).toFixed(1)}s
              </span>
            </div>
            {log.error ? <p className="mt-2 font-medium text-brand-600">{log.error}</p> : null}
            {log.warnings.length > 0 ? (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-ink-500">
                {log.warnings.slice(0, 8).map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
                {log.warnings.length > 8 ? <li>…and {log.warnings.length - 8} more</li> : null}
              </ul>
            ) : null}
          </article>
        ))}
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-100 py-1 last:border-0">
      <dt className="text-ink-500">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
