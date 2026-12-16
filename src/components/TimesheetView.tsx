"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

export type TimesheetLine = {
  classId: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  status: "taught" | "upcoming" | "in progress";
  check: "confirmed" | "no-show" | "excused" | "awaiting check" | null;
  paidHours: number;
};

export type TimesheetRow = {
  userId: string;
  userName: string;
  userEmail: string;
  taughtHours: number;
  confirmedHours: number;
  awaitingCheckHours: number;
  scheduledHours: number;
  lines: TimesheetLine[];
};

export type TimesheetResponse = {
  period: { start: string; endExclusive: string; label: string };
  payPeriodType: string;
  timezone: string;
  taughtHours: number;
  confirmedHours: number;
  awaitingCheckHours: number;
  scheduledHours: number;
  rows: TimesheetRow[];
};

type Props = {
  /** Admins see every instructor and get CSV export. */
  admin?: boolean;
};

/** One badge per line: the attendance check once a class has ended, otherwise where it stands. */
function lineBadge(line: TimesheetLine): { text: string; cls: string } {
  if (line.check === "confirmed") return { text: "confirmed", cls: "bg-emerald-100 text-emerald-800" };
  if (line.check === "no-show") return { text: "no-show", cls: "bg-brand-100 text-brand-800" };
  if (line.check === "excused") return { text: "excused", cls: "bg-slate-100 text-ink-700" };
  if (line.check === "awaiting check") return { text: "awaiting check", cls: "bg-amber-50 text-amber-800" };
  if (line.status === "in progress") return { text: "in progress", cls: "bg-navy-100 text-navy-800" };
  return { text: "scheduled", cls: "bg-slate-100 text-ink-700" };
}

/**
 * Hours per pay period, built from the classes each instructor is signed up
 * to teach. Classes that have ended count as taught; the rest are scheduled.
 */
export function TimesheetView({ admin = false }: Props) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<TimesheetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<TimesheetResponse>(`/api/timesheets?offset=${offset}`));
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [offset]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost" aria-label="Previous period" onClick={() => setOffset((value) => value - 1)}>
            ←
          </button>
          <span className="text-sm font-semibold">{data?.period.label ?? "…"}</span>
          <button type="button" className="btn btn-ghost" aria-label="Next period" onClick={() => setOffset((value) => value + 1)}>
            →
          </button>
          {offset !== 0 ? (
            <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setOffset(0)}>
              This period
            </button>
          ) : null}
        </div>
        {admin ? (
          <a className="btn btn-ghost" href={`/api/timesheets/export?offset=${offset}`}>
            Export CSV
          </a>
        ) : null}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="card p-3">
          <p className="text-xs font-semibold text-ink-500">Confirmed</p>
          <p className="text-xl font-black text-emerald-700">{(data?.confirmedHours ?? 0).toFixed(2)} h</p>
        </div>
        <div className="card p-3">
          <p className="text-xs font-semibold text-ink-500">Awaiting check</p>
          <p className="text-xl font-black">{(data?.awaitingCheckHours ?? 0).toFixed(2)} h</p>
        </div>
        <div className="card p-3">
          <p className="text-xs font-semibold text-ink-500">Scheduled</p>
          <p className="text-xl font-black">{(data?.scheduledHours ?? 0).toFixed(2)} h</p>
        </div>
      </div>
      <p className="text-xs text-ink-500">
        Confirmed hours are the ones an admin checked attendance for. Those are the hours that go to payroll.
      </p>

      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      {!loading && (data?.rows.length ?? 0) === 0 ? (
        <div className="card p-6 text-sm text-ink-500">
          No classes taught in this pay period. Pick some up on the Teach page.
        </div>
      ) : null}

      {data?.rows.map((row) => (
        <section key={row.userId} className="card overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="font-semibold">{row.userName}</h2>
              {admin ? <p className="text-xs text-ink-500">{row.userEmail}</p> : null}
            </div>
            <div className="text-right">
              <p className="text-sm font-bold">{row.confirmedHours.toFixed(2)} h confirmed</p>
              {row.awaitingCheckHours > 0 ? (
                <p className="text-xs text-amber-800">{row.awaitingCheckHours.toFixed(2)} h awaiting check</p>
              ) : null}
              {row.scheduledHours > 0 ? (
                <p className="text-xs text-ink-500">+ {row.scheduledHours.toFixed(2)} h scheduled</p>
              ) : null}
            </div>
          </header>
          <ul className="divide-y divide-slate-100">
            {row.lines.map((line) => (
              <li key={line.classId} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-medium leading-tight">{line.name}</p>
                  <p className="text-xs text-ink-500">
                    {formatDay(line.date)} · {formatClockTime(line.startTime)} – {formatClockTime(line.endTime)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`badge ${lineBadge(line).cls}`}>{lineBadge(line).text}</span>
                  <span className="w-12 text-right text-sm font-semibold">
                    {(line.check === "confirmed" ? line.paidHours : line.hours).toFixed(2)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function formatDay(date: string): string {
  // `date` is a gym-local YYYY-MM-DD; noon UTC keeps the weekday right everywhere.
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}
