"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type SignupRow = {
  signupId: string;
  status: "booked" | "waitlisted";
  classId: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  instructor: string;
  cancelled: boolean;
  past: boolean;
};

export default function MyClassesPage() {
  const [rows, setRows] = useState<SignupRow[]>([]);
  const [includePast, setIncludePast] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ signups: SignupRow[] }>(`/api/signups?includePast=${includePast}`);
      setRows(data.signups);
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [includePast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function cancel(row: SignupRow) {
    setBusyId(row.signupId);
    try {
      await api(`/api/signups/${row.signupId}`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">My classes</h1>
          <p className="text-sm text-ink-500">Reservations and waitlist spots.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-700">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={includePast}
            onChange={(event) => setIncludePast(event.target.checked)}
          />
          Include past
        </label>
      </header>

      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      {!loading && rows.length === 0 ? (
        <div className="card p-6 text-sm text-ink-500">
          Nothing booked.{" "}
          <Link href="/schedule" className="font-semibold text-brand-600">
            Find a class
          </Link>
          .
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((row) => (
          <article key={row.signupId} className="card flex items-start justify-between gap-3 p-4">
            <div>
              <h2 className="font-semibold leading-tight">{row.name}</h2>
              <p className="text-sm text-ink-500">
                {row.date} · {formatClockTime(row.startTime)}–{formatClockTime(row.endTime)}
                {row.location ? ` · ${row.location}` : ""}
              </p>
              <span
                className={`badge mt-2 ${
                  row.cancelled
                    ? "bg-slate-100 text-ink-500"
                    : row.status === "booked"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {row.cancelled ? "class cancelled" : row.status}
              </span>
            </div>
            {!row.past ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busyId === row.signupId}
                onClick={() => cancel(row)}
              >
                {busyId === row.signupId ? "…" : "Cancel"}
              </button>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}
