"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type AdminClass = {
  _id: string;
  name: string;
  instructor: string;
  location: string;
  date: string;
  startTime: string;
  endTime: string;
  maxCapacity: number;
  booked: number;
  waitlisted: number;
  cancelled: boolean;
  capacityOverridden: boolean;
  source: string;
};

export default function AdminClassesPage() {
  const [classes, setClasses] = useState<AdminClass[]>([]);
  const [days, setDays] = useState(14);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [applySeries, setApplySeries] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ days: String(days), limit: "300" });
      if (search.trim()) params.set("search", search.trim());
      const data = await api<{ classes: AdminClass[] }>(`/api/classes?${params.toString()}`);
      setClasses(data.classes);
      setError("");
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

  async function saveCapacity(item: AdminClass) {
    const raw = draft[item._id];
    if (raw === undefined || raw === "") return;
    const maxCapacity = Number(raw);
    if (!Number.isInteger(maxCapacity) || maxCapacity < 0) {
      setError("Capacity must be a whole number.");
      return;
    }

    setBusyId(item._id);
    setNotice("");
    try {
      const result = await api<{ promotedFromWaitlist: number; seriesUpdated: number }>(`/api/classes/${item._id}`, {
        method: "PATCH",
        json: { maxCapacity, applyToSeries: Boolean(applySeries[item._id]) },
      });
      setNotice(
        `Capacity for ${item.name} set to ${maxCapacity}` +
          (result.promotedFromWaitlist ? ` · promoted ${result.promotedFromWaitlist} from the waitlist` : "") +
          (result.seriesUpdated ? ` · applied to ${result.seriesUpdated} future occurrence(s)` : ""),
      );
      setDraft((current) => ({ ...current, [item._id]: "" }));
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleCancelled(item: AdminClass) {
    setBusyId(item._id);
    try {
      await api(`/api/classes/${item._id}`, { method: "PATCH", json: { cancelled: !item.cancelled } });
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-bold">Classes &amp; capacity</h2>
        <p className="text-sm text-ink-500">
          Capacity you set here is marked as an override, so the next ZenPlanner sync will not change it back.
        </p>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          className="input sm:flex-1"
          placeholder="Search class name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select className="select sm:w-48" value={days} onChange={(event) => setDays(Number(event.target.value))}>
          <option value={7}>Next 7 days</option>
          <option value={14}>Next 14 days</option>
          <option value={30}>Next 30 days</option>
          <option value={60}>Next 60 days</option>
        </select>
      </div>

      {notice ? <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Class</th>
              <th>When</th>
              <th>Booked</th>
              <th>Capacity</th>
              <th>Set capacity</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {classes.map((item) => (
              <tr key={item._id} className={item.cancelled ? "opacity-60" : ""}>
                <td>
                  <Link href={`/admin/classes/${item._id}`} className="font-medium underline">
                    {item.name}
                  </Link>
                  <div className="text-xs text-ink-500">
                    {item.instructor || "—"} · {item.location || "—"} · {item.source}
                  </div>
                </td>
                <td>
                  {item.date}
                  <div className="text-xs text-ink-500">
                    {formatClockTime(item.startTime)}–{formatClockTime(item.endTime)}
                  </div>
                </td>
                <td>
                  {item.booked}
                  {item.waitlisted ? <span className="text-xs text-amber-700"> (+{item.waitlisted} wait)</span> : null}
                </td>
                <td>
                  {item.maxCapacity}
                  {item.capacityOverridden ? (
                    <span className="ml-2 badge bg-slate-100 text-ink-500">override</span>
                  ) : null}
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    <input
                      className="input w-20"
                      inputMode="numeric"
                      placeholder={String(item.maxCapacity)}
                      value={draft[item._id] ?? ""}
                      onChange={(event) => setDraft((current) => ({ ...current, [item._id]: event.target.value }))}
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === item._id}
                      onClick={() => saveCapacity(item)}
                    >
                      Save
                    </button>
                  </div>
                  <label className="mt-1 flex items-center gap-1 text-xs text-ink-500">
                    <input
                      type="checkbox"
                      checked={Boolean(applySeries[item._id])}
                      onChange={(event) =>
                        setApplySeries((current) => ({ ...current, [item._id]: event.target.checked }))
                      }
                    />
                    apply to future occurrences
                  </label>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busyId === item._id}
                    onClick={() => toggleCancelled(item)}
                  >
                    {item.cancelled ? "Restore" : "Cancel"}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && classes.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-ink-500">
                  No classes in this window. Run a sync from the Sync tab.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
