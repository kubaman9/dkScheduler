"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

export type TimesheetRow = {
  userId: string;
  userName: string;
  userEmail: string;
  totalHours: number;
  openShift: boolean;
  shifts: Array<{
    clockInId: string;
    clockIn: string;
    clockOutId: string | null;
    clockOut: string | null;
    hours: number;
    open: boolean;
    location: string;
    edited: boolean;
  }>;
  orphanPunches: Array<{ _id: string; type: "in" | "out"; timestamp: string }>;
};

export type TimesheetResponse = {
  period: { start: string; endExclusive: string; label: string };
  payPeriodType: string;
  timezone: string;
  totalHours: number;
  rows: TimesheetRow[];
};

type Props = {
  /** Admins get period navigation, per-punch editing and CSV export. */
  admin?: boolean;
};

/**
 * Shared timesheet table. Staff see only their own rows (the API enforces
 * that); admins additionally get edit/delete controls with a reason field
 * that lands in the punch's audit trail.
 */
export function TimesheetView({ admin = false }: Props) {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<TimesheetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ punchId: string; value: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);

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

  const timeZone = data?.timezone ?? "America/Chicago";

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    try {
      await api(`/api/punches/${editing.punchId}`, {
        method: "PATCH",
        json: { timestamp: new Date(editing.value).toISOString(), reason: editing.reason },
      });
      setEditing(null);
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function remove(punchId: string) {
    const reason = window.prompt("Reason for deleting this punch? (recorded in the audit trail)");
    if (reason === null) return;
    setBusy(true);
    try {
      await api(`/api/punches/${punchId}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setOffset((value) => value - 1)}>
            ← Previous
          </button>
          <span className="text-sm font-semibold">{data?.period.label ?? "…"}</span>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={offset >= 0}
            onClick={() => setOffset((value) => Math.min(0, value + 1))}
          >
            Next →
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-ink-500">
            Total <strong className="text-ink-900">{(data?.totalHours ?? 0).toFixed(2)} h</strong>
          </span>
          {admin ? (
            <a className="btn btn-ghost" href={`/api/timesheets/export?offset=${offset}`}>
              Export CSV
            </a>
          ) : null}
        </div>
      </div>

      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      {!loading && (data?.rows.length ?? 0) === 0 ? (
        <div className="card p-6 text-sm text-ink-500">No punches recorded in this pay period.</div>
      ) : null}

      {data?.rows.map((row) => (
        <section key={row.userId} className="card overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="font-semibold">{row.userName}</h2>
              <p className="text-xs text-ink-500">{row.userEmail}</p>
            </div>
            <div className="flex items-center gap-2">
              {row.openShift ? <span className="badge bg-emerald-100 text-emerald-800">on the clock</span> : null}
              <span className="text-sm font-bold">{row.totalHours.toFixed(2)} h</span>
            </div>
          </header>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Clock in</th>
                  <th>Clock out</th>
                  <th>Hours</th>
                  <th>Location</th>
                  {admin ? <th>Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {row.shifts.map((shift) => (
                  <tr key={shift.clockInId}>
                    <td>
                      {formatStamp(shift.clockIn, timeZone)}
                      {shift.edited ? <span className="ml-2 badge bg-amber-100 text-amber-800">edited</span> : null}
                    </td>
                    <td>{shift.clockOut ? formatStamp(shift.clockOut, timeZone) : "— still clocked in"}</td>
                    <td>{shift.hours.toFixed(2)}</td>
                    <td>{shift.location || "—"}</td>
                    {admin ? (
                      <td className="space-x-2">
                        <button
                          type="button"
                          className="text-xs font-semibold text-ink-700 underline"
                          onClick={() =>
                            setEditing({ punchId: shift.clockInId, value: toLocalInput(shift.clockIn), reason: "" })
                          }
                        >
                          edit in
                        </button>
                        {shift.clockOutId ? (
                          <button
                            type="button"
                            className="text-xs font-semibold text-ink-700 underline"
                            onClick={() =>
                              setEditing({
                                punchId: shift.clockOutId!,
                                value: toLocalInput(shift.clockOut!),
                                reason: "",
                              })
                            }
                          >
                            edit out
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="text-xs font-semibold text-brand-600 underline"
                          onClick={() => remove(shift.clockInId)}
                        >
                          delete
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
                {row.orphanPunches.map((punch) => (
                  <tr key={punch._id} className="bg-amber-50">
                    <td colSpan={admin ? 4 : 4}>
                      Unmatched <strong>{punch.type}</strong> punch at {formatStamp(punch.timestamp, timeZone)} — needs
                      an admin correction.
                    </td>
                    {admin ? (
                      <td>
                        <button
                          type="button"
                          className="text-xs font-semibold text-brand-600 underline"
                          onClick={() => remove(punch._id)}
                        >
                          delete
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {editing ? (
        <div className="fixed inset-0 z-30 grid place-items-center bg-ink-900/40 p-4">
          <div className="card w-full max-w-md space-y-4 p-5">
            <h3 className="font-bold">Edit punch time</h3>
            <div>
              <label className="label" htmlFor="edit-time">
                New time (your device&apos;s timezone)
              </label>
              <input
                id="edit-time"
                type="datetime-local"
                className="input"
                value={editing.value}
                onChange={(event) => setEditing({ ...editing, value: event.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="edit-reason">
                Reason (stored in the audit trail)
              </label>
              <input
                id="edit-reason"
                className="input"
                value={editing.reason}
                onChange={(event) => setEditing({ ...editing, reason: event.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={saveEdit}>
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatStamp(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** `datetime-local` needs a local-clock string, not an ISO instant. */
function toLocalInput(iso: string): string {
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
