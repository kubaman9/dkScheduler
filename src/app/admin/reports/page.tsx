"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import type { Report, ReportKind } from "@/lib/reports";

type Preset = "pay" | "lastpay" | "month" | "lastmonth" | "custom";

const KINDS: Array<{ key: ReportKind; label: string; detail: string }> = [
  { key: "hours", label: "Hours", detail: "Confirmed and scheduled hours per instructor, for payroll" },
  { key: "classes", label: "Classes", detail: "How often each class ran and who covered it" },
  { key: "masters", label: "Masters Club", detail: "Confirmed assists per Masters Club member" },
  { key: "coverage", label: "Coverage", detail: "Cover requests, no-shows, late drops and attendance checks" },
];

const PRESETS: Array<{ key: Preset; label: string }> = [
  { key: "pay", label: "This pay period" },
  { key: "lastpay", label: "Last pay period" },
  { key: "month", label: "This month" },
  { key: "lastmonth", label: "Last month" },
  { key: "custom", label: "Pick dates" },
];

function queryString(kind: ReportKind, preset: Preset, from: string, to: string, format?: "csv") {
  const params = new URLSearchParams({ type: kind, preset });
  if (preset === "custom") {
    params.set("from", from);
    params.set("to", to);
  }
  if (format) params.set("format", format);
  return params.toString();
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function AdminReportsPage() {
  const [kind, setKind] = useState<ReportKind>("hours");
  const [preset, setPreset] = useState<Preset>("pay");
  const [from, setFrom] = useState(() => `${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const customReady = preset !== "custom" || (from && to && from <= to);
  const qs = useMemo(() => queryString(kind, preset, from, to), [kind, preset, from, to]);

  const load = useCallback(async () => {
    if (!customReady) {
      setError("The end date is before the start date.");
      return;
    }
    setLoading(true);
    try {
      setReport(await api<Report>(`/api/admin/reports?${qs}`));
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [qs, customReady]);

  useEffect(() => {
    void load();
  }, [load]);

  const generated = report
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(report.generatedAt))
    : "";

  return (
    <div className="space-y-5">
      <header className="print:hidden">
        <h2 className="text-lg font-bold">Reports</h2>
        <p className="text-sm text-ink-500">
          Pick a report and the dates. Download it as a spreadsheet (CSV) or print it, or save it as a PDF from the
          print screen.
        </p>
      </header>

      <section className="space-y-4 print:hidden">
        <div>
          <p className="label">Report</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {KINDS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={kind === option.key}
                onClick={() => setKind(option.key)}
                className={`rounded-xl border px-2 py-2.5 text-sm font-bold transition ${
                  kind === option.key
                    ? "border-navy-800 bg-navy-800 text-white"
                    : "border-slate-200 bg-white text-ink-700 hover:bg-slate-50"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-ink-500">{KINDS.find((k) => k.key === kind)?.detail}</p>
        </div>

        <div>
          <p className="label">Dates</p>
          <div className="-mx-4 flex gap-2 overflow-x-auto no-scrollbar px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {PRESETS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={preset === option.key}
                onClick={() => setPreset(option.key)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
                  preset === option.key ? "bg-brand-700 text-white" : "bg-slate-100 text-ink-700 hover:bg-slate-200"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {preset === "custom" ? (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="label">From</span>
                <input type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="block">
                <span className="label">To</span>
                <input type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
          ) : null}
        </div>
      </section>

      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-800 print:hidden">{error}</p> : null}

      {report ? (
        <section className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
          <div className="hidden print:block">
            <p className="text-xs font-bold uppercase tracking-widest text-brand-700">DK Fitness Arts</p>
            <h1 className="text-2xl font-black">{report.title}</h1>
            <p className="text-sm text-ink-700">
              {report.label} · made {generated}
            </p>
          </div>

          <div className="rounded-2xl bg-navy-900 p-4 text-white print:bg-white print:p-0 print:text-ink-900">
            <div className="flex items-baseline justify-between gap-3 print:hidden">
              <p className="font-bold">{report.title}</p>
              <p className="text-xs text-navy-100">{report.label}</p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 print:mt-0">
              {report.summary.map((item) => (
                <div key={item.label} className="rounded-xl bg-white/10 p-3 print:border print:border-slate-200">
                  <p className="text-xs text-navy-100 print:text-ink-500">{item.label}</p>
                  <p className="text-xl font-black">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 print:hidden">
            <a className="btn btn-primary w-full" href={`/api/admin/reports?${queryString(kind, preset, from, to, "csv")}`}>
              Download CSV
            </a>
            <button type="button" className="btn btn-blue w-full" onClick={() => window.print()}>
              Print or PDF
            </button>
          </div>

          {report.rows.length === 0 ? (
            <p className="card p-5 text-sm text-ink-500">Nothing to report for these dates.</p>
          ) : (
            <>
              {/* Phone: one card per row. */}
              <ul className="space-y-2 sm:hidden print:hidden">
                {report.rows.map((row, index) => (
                  <li key={index} className="card p-4">
                    <p className="font-bold leading-tight">{row[0]}</p>
                    {report.columns[1] === "Email" && row[1] ? (
                      <p className="text-xs text-ink-500">{row[1]}</p>
                    ) : null}
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                      {report.columns.map((column, i) =>
                        i === 0 || column === "Email" ? null : (
                          <div key={column} className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-1">
                            <dt className="text-xs text-ink-500">{column}</dt>
                            <dd className="text-sm font-semibold tabular-nums">{row[i]}</dd>
                          </div>
                        ),
                      )}
                    </dl>
                  </li>
                ))}
                {report.total ? (
                  <li className="rounded-xl border border-brand-200 bg-brand-50 p-4">
                    <p className="font-bold text-brand-800">Total</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                      {report.columns.map((column, i) =>
                        i === 0 || column === "Email" ? null : (
                          <div key={column} className="flex items-baseline justify-between gap-2">
                            <dt className="text-xs text-ink-500">{column}</dt>
                            <dd className="text-sm font-bold tabular-nums">{report.total![i]}</dd>
                          </div>
                        ),
                      )}
                    </dl>
                  </li>
                ) : null}
              </ul>

              {/* Wider screens and print: a table. */}
              <div className="card table-wrap hidden sm:block print:block">
                <table className="table">
                  <thead>
                    <tr>
                      {report.columns.map((column, i) => (
                        <th key={column} className={report.numeric[i] ? "text-right" : ""}>
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, index) => (
                      <tr key={index}>
                        {row.map((cell, i) => (
                          <td key={i} className={report.numeric[i] ? "text-right tabular-nums" : i === 0 ? "font-semibold" : ""}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {report.total ? (
                      <tr className="bg-brand-50 font-bold">
                        {report.total.map((cell, i) => (
                          <td key={i} className={report.numeric[i] ? "text-right tabular-nums" : ""}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <p className="text-xs text-ink-500">{report.note}</p>
        </section>
      ) : loading ? (
        <p className="text-sm text-ink-500">Loading…</p>
      ) : null}
    </div>
  );
}
