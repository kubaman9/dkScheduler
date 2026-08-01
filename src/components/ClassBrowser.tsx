"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type ClassItem = {
  _id: string;
  name: string;
  description: string;
  instructor: string;
  location: string;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  maxCapacity: number;
  booked: number;
  waitlisted: number;
  spotsLeft: number;
  full: boolean;
  cancelled: boolean;
  waitlistEnabled: boolean;
  mySignup: { _id: string; status: "booked" | "waitlisted" } | null;
};

type ClassesResponse = { timezone: string; from: string; to: string; classes: ClassItem[] };

const RANGES = [
  { label: "Next 7 days", days: 7 },
  { label: "Next 2 weeks", days: 14 },
  { label: "Next 30 days", days: 30 },
];

export function ClassBrowser() {
  const { data: session, status: authStatus } = useSession();
  const [data, setData] = useState<ClassesResponse | null>(null);
  const [days, setDays] = useState(14);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ days: String(days) });
      if (search.trim()) params.set("search", search.trim());
      setData(await api<ClassesResponse>(`/api/classes?${params.toString()}`));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [days, search]);

  useEffect(() => {
    const timer = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, ClassItem[]>();
    for (const item of data?.classes ?? []) {
      if (!map.has(item.date)) map.set(item.date, []);
      map.get(item.date)!.push(item);
    }
    return [...map.entries()];
  }, [data]);

  async function book(item: ClassItem) {
    setBusyId(item._id);
    setNotice("");
    setError("");
    try {
      const result = await api<{ status: "booked" | "waitlisted"; position?: number }>("/api/signups", {
        method: "POST",
        json: { classId: item._id },
      });
      setNotice(
        result.status === "booked"
          ? `You're booked into ${item.name}.`
          : `${item.name} is full — you're #${result.position ?? "?"} on the waitlist.`,
      );
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(item: ClassItem) {
    if (!item.mySignup) return;
    setBusyId(item._id);
    setNotice("");
    setError("");
    try {
      await api(`/api/signups/${item.mySignup._id}`, { method: "DELETE" });
      setNotice(`Cancelled your spot in ${item.name}.`);
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="label" htmlFor="class-search">
            Search classes
          </label>
          <input
            id="class-search"
            className="input"
            placeholder="Tiger Tots, Kickboxing…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="sm:w-48">
          <label className="label" htmlFor="class-range">
            Range
          </label>
          <select
            id="class-range"
            className="select"
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            {RANGES.map((range) => (
              <option key={range.days} value={range.days}>
                {range.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {notice ? (
        <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{notice}</p>
      ) : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm font-medium text-brand-700">{error}</p> : null}

      {loading ? <p className="text-sm text-ink-500">Loading schedule…</p> : null}

      {!loading && grouped.length === 0 ? (
        <div className="card p-6 text-sm text-ink-500">
          No classes in this range yet. If the schedule looks empty, an admin can run a ZenPlanner sync from{" "}
          <Link className="font-semibold text-brand-600" href="/admin/sync">
            Admin → Sync
          </Link>
          .
        </div>
      ) : null}

      {grouped.map(([date, items]) => (
        <section key={date} className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{friendlyDate(date)}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {items.map((item) => (
              <article key={item._id} className="card flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold leading-tight">{item.name}</h3>
                    <p className="mt-0.5 text-sm text-ink-500">
                      {formatClockTime(item.startTime)} – {formatClockTime(item.endTime)}
                      {item.location ? ` · ${item.location}` : ""}
                    </p>
                    {item.instructor ? <p className="text-sm text-ink-500">with {item.instructor}</p> : null}
                  </div>
                  <StatusBadge item={item} />
                </div>

                {item.description ? (
                  <p className="line-clamp-3 text-sm text-ink-700">{item.description}</p>
                ) : null}

                <div className="mt-auto flex items-center justify-between gap-3">
                  <span className="text-xs text-ink-500">
                    {item.booked}/{item.maxCapacity} booked
                    {item.waitlisted > 0 ? ` · ${item.waitlisted} waiting` : ""}
                  </span>

                  {item.cancelled ? (
                    <span className="text-xs font-semibold text-brand-600">Cancelled</span>
                  ) : authStatus !== "authenticated" ? (
                    <Link href="/login" className="btn btn-ghost">
                      Sign in to book
                    </Link>
                  ) : item.mySignup ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busyId === item._id}
                      onClick={() => cancel(item)}
                    >
                      {busyId === item._id ? "…" : "Cancel"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === item._id || (item.full && !item.waitlistEnabled)}
                      onClick={() => book(item)}
                    >
                      {busyId === item._id ? "…" : item.full ? "Join waitlist" : "Reserve"}
                    </button>
                  )}
                </div>
                {session?.user?.role === "admin" ? (
                  <Link href={`/admin/classes/${item._id}`} className="text-xs font-semibold text-ink-500 underline">
                    Manage roster
                  </Link>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function StatusBadge({ item }: { item: ClassItem }) {
  if (item.cancelled) return <span className="badge bg-slate-100 text-ink-500">Cancelled</span>;
  if (item.mySignup?.status === "booked") return <span className="badge bg-emerald-100 text-emerald-800">Booked</span>;
  if (item.mySignup?.status === "waitlisted") return <span className="badge bg-amber-100 text-amber-800">Waitlisted</span>;
  if (item.full) return <span className="badge bg-brand-100 text-brand-700">Full</span>;
  return <span className="badge bg-slate-100 text-ink-700">{item.spotsLeft} left</span>;
}

function friendlyDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}
