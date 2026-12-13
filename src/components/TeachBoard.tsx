"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type ClassItem = {
  _id: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  booked: number;
  maxCapacity: number;
  cancelled: boolean;
  teacher: { id: string; name: string } | null;
  teaching: boolean;
};

type Instructor = { id: string; name: string; role: string };

const FILTERS = [
  { key: "open", label: "Needs instructor" },
  { key: "mine", label: "Mine" },
  { key: "all", label: "All" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

/**
 * Where instructors pick up classes. Hours on the timesheet come from these
 * sign-ups. Admins can also assign or remove anyone from here.
 */
export function TeachBoard() {
  const { data: session } = useSession();
  const isAdmin = session?.user?.role === "admin";
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [filter, setFilter] = useState<FilterKey>("open");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api<{ classes: ClassItem[] }>("/api/classes?days=14");
      setClasses(result.classes.filter((c) => !c.cancelled));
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

  useEffect(() => {
    if (!isAdmin) return;
    api<{ instructors: Instructor[] }>("/api/instructors")
      .then((result) => setInstructors(result.instructors))
      .catch(() => setInstructors([]));
  }, [isAdmin]);

  const counts = useMemo(
    () => ({
      open: classes.filter((c) => !c.teacher).length,
      mine: classes.filter((c) => c.teaching).length,
      all: classes.length,
    }),
    [classes],
  );

  const grouped = useMemo(() => {
    const shown = classes.filter((c) =>
      filter === "open" ? !c.teacher : filter === "mine" ? c.teaching : true,
    );
    const map = new Map<string, ClassItem[]>();
    for (const item of shown) {
      if (!map.has(item.date)) map.set(item.date, []);
      map.get(item.date)!.push(item);
    }
    return [...map.entries()];
  }, [classes, filter]);

  async function run(item: ClassItem, action: () => Promise<unknown>, message: string) {
    setBusyId(item._id);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(message);
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const teach = (item: ClassItem) =>
    run(item, () => api(`/api/classes/${item._id}/teach`, { method: "POST", json: {} }), `You're teaching ${item.name}.`);

  const drop = (item: ClassItem) =>
    run(item, () => api(`/api/classes/${item._id}/teach`, { method: "DELETE" }), `${item.name} is open again.`);

  const assign = (item: ClassItem, teacherId: string) => {
    if (!teacherId) return drop(item);
    const name = instructors.find((i) => i.id === teacherId)?.name ?? "them";
    return run(
      item,
      () => api(`/api/classes/${item._id}/teach`, { method: "POST", json: { teacherId } }),
      `Assigned ${name} to ${item.name}.`,
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => setFilter(option.key)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
              filter === option.key ? "bg-ink-900 text-white" : "bg-slate-100 text-ink-700"
            }`}
          >
            {option.label} <span className="opacity-70">{counts[option.key]}</span>
          </button>
        ))}
      </div>

      {notice ? <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading && classes.length === 0 ? <p className="text-sm text-ink-500">Loading…</p> : null}

      {!loading && grouped.length === 0 ? (
        <div className="card p-6 text-sm text-ink-500">
          {filter === "open"
            ? "Every class in the next two weeks has an instructor."
            : filter === "mine"
              ? "You aren't teaching anything in the next two weeks yet."
              : "No classes in the next two weeks."}
        </div>
      ) : null}

      {grouped.map(([date, items]) => (
        <section key={date} className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{formatDay(date)}</h2>
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item._id} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold leading-tight">{item.name}</p>
                    <p className="text-sm text-ink-500">
                      {formatClockTime(item.startTime)} – {formatClockTime(item.endTime)} · {item.booked}/
                      {item.maxCapacity} booked
                    </p>
                    <p className="mt-1 text-sm">
                      {item.teacher ? (
                        <span className={item.teaching ? "font-semibold text-emerald-700" : "text-ink-700"}>
                          {item.teaching ? "You're teaching" : `Taught by ${item.teacher.name}`}
                        </span>
                      ) : (
                        <span className="font-semibold text-amber-700">Needs an instructor</span>
                      )}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {!item.teacher ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === item._id}
                        onClick={() => teach(item)}
                      >
                        Teach this
                      </button>
                    ) : item.teaching ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busyId === item._id}
                        onClick={() => drop(item)}
                      >
                        Drop
                      </button>
                    ) : null}
                  </div>
                </div>
                {isAdmin && instructors.length > 0 ? (
                  <label className="mt-3 flex items-center gap-2 text-sm">
                    <span className="shrink-0 text-ink-500">Assign</span>
                    <select
                      className="select py-1.5"
                      value={item.teacher?.id ?? ""}
                      disabled={busyId === item._id}
                      onChange={(event) => assign(item, event.target.value)}
                    >
                      <option value="">Nobody yet</option>
                      {instructors.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function formatDay(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}
