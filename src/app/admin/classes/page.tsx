"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";
import { NewClassForm } from "@/components/NewClassForm";

type AdminClass = {
  _id: string;
  name: string;
  instructor: string;
  location: string;
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  cancelled: boolean;
  source: string;
  teacher: { id: string; name: string } | null;
  coTeachers: Array<{ id: string; name: string }>;
  assistants: Array<{ id: string; name: string }>;
  assistSpotsLeft: number;
  assistantCapacity: number;
};

type Instructor = { id: string; name: string };
type MastersMember = { _id: string; name: string };

const SOURCE_LABEL: Record<string, string> = {
  website: "from DK's timetable",
  manual: "added by an admin",
  "zenplanner-api": "from ZenPlanner",
  "zenplanner-scrape": "from ZenPlanner",
};

function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function AdminClassesPage() {
  const [classes, setClasses] = useState<AdminClass[]>([]);
  const [days, setDays] = useState(7);
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [masters, setMasters] = useState<MastersMember[]>([]);

  useEffect(() => {
    api<{ instructors: Instructor[] }>("/api/instructors")
      .then((result) => setInstructors(result.instructors))
      .catch(() => setInstructors([]));
    api<{ users: MastersMember[] }>("/api/admin/users?role=masters&active=true")
      .then((result) => setMasters(result.users))
      .catch(() => setMasters([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ days: String(days), limit: "300" });
      if (search.trim()) params.set("search", search.trim());
      const data = await api<{ classes: AdminClass[] }>(
        `/api/classes?${params.toString()}`,
      );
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

  async function run(
    item: AdminClass,
    action: () => Promise<unknown>,
    message: string,
  ) {
    setBusyId(item._id);
    setNotice("");
    try {
      await action();
      setNotice(message);
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  function assign(item: AdminClass, teacherId: string) {
    if (teacherId) {
      const name =
        instructors.find((i) => i.id === teacherId)?.name ?? "instructor";
      return run(
        item,
        () =>
          api(`/api/classes/${item._id}/teach`, {
            method: "POST",
            json: { teacherId },
          }),
        `Assigned ${name} to ${item.name}.`,
      );
    }
    return run(
      item,
      () => api(`/api/classes/${item._id}/teach`, { method: "DELETE" }),
      `${item.name} has no instructor now.`,
    );
  }

  function addInstructor(item: AdminClass, teacherId: string) {
    if (!teacherId) return;
    const name = instructors.find((i) => i.id === teacherId)?.name ?? "them";
    return run(
      item,
      () => api(`/api/classes/${item._id}/teach`, { method: "POST", json: { teacherId, as: "extra" } }),
      `${name} is teaching ${item.name} too.`,
    );
  }

  function removeInstructor(item: AdminClass, person: { id: string; name: string }) {
    return run(
      item,
      () => api(`/api/classes/${item._id}/teach?userId=${encodeURIComponent(person.id)}`, { method: "DELETE" }),
      `${person.name} is off ${item.name}.`,
    );
  }

  function addAssistant(item: AdminClass, userId: string) {
    if (!userId) return;
    const name = masters.find((m) => m._id === userId)?.name ?? "them";
    return run(
      item,
      () => api(`/api/classes/${item._id}/assist`, { method: "POST", json: { userId } }),
      `${name} is assisting ${item.name}.`,
    );
  }

  function removeAssistant(item: AdminClass, person: { id: string; name: string }) {
    return run(
      item,
      () => api(`/api/classes/${item._id}/assist?userId=${encodeURIComponent(person.id)}`, { method: "DELETE" }),
      `${person.name} is no longer assisting ${item.name}.`,
    );
  }

  function toggleCancelled(item: AdminClass) {
    return run(
      item,
      () =>
        api(`/api/classes/${item._id}`, {
          method: "PATCH",
          json: { cancelled: !item.cancelled },
        }),
      item.cancelled
        ? `${item.name} is back on the schedule.`
        : `${item.name} is cancelled. It won't count toward hours.`,
    );
  }

  function setCapacity(item: AdminClass, value: string) {
    return run(
      item,
      () =>
        api(`/api/classes/${item._id}`, {
          method: "PATCH",
          json: { assistantCapacity: value === "" ? null : Number(value) },
        }),
      `${item.name} now has ${value === "" ? "the usual number of" : value} Masters spot${value === "1" ? "" : "s"}.`,
    );
  }

  const visible = openOnly
    ? classes.filter((item) => !item.teacher && !item.cancelled)
    : classes;
  const grouped = useMemo(() => {
    const map = new Map<string, AdminClass[]>();
    for (const item of visible) {
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    }
    return [...map.entries()];
  }, [visible]);
  const openCount = classes.filter(
    (item) => !item.teacher && !item.cancelled,
  ).length;

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-bold">Classes</h2>
        <p className="text-sm text-ink-500">
          Assign who teaches each class (a class can have more than one instructor), add one-off classes, set Masters spots, or
          cancel one. Cancelled classes stay in the history. Every instructor on a class gets its hours.
        </p>
      </header>

      <NewClassForm
        onCreated={(name) => {
          setNotice(`Added ${name} to the schedule.`);
          void load();
        }}
      />

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          className="input sm:flex-1"
          placeholder="Search class name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          className="select sm:w-44"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          <option value={7}>Next 7 days</option>
          <option value={14}>Next 14 days</option>
          <option value={30}>Next 30 days</option>
        </select>
      </div>

      <label className="flex items-center gap-2 text-sm text-ink-700">
        <input
          type="checkbox"
          checked={openOnly}
          onChange={(event) => setOpenOnly(event.target.checked)}
        />
        Only classes that need an instructor ({openCount})
      </label>

      {notice ? (
        <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">
          {error}
        </p>
      ) : null}
      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      {!loading && visible.length === 0 ? (
        <p className="card p-4 text-sm text-ink-500">
          {openOnly
            ? "Every class in this window has an instructor."
            : "No classes in this window. Run a sync from the Sync tab."}
        </p>
      ) : null}

      {grouped.map(([date, items]) => (
        <section key={date} className="space-y-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink-500">
            {formatDay(date)}
          </h3>
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item._id}
                className={`card p-4 ${item.cancelled ? "opacity-60" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold leading-tight">
                      {item.name}
                      {item.cancelled ? (
                        <span className="ml-2 badge bg-slate-100 text-ink-500">
                          cancelled
                        </span>
                      ) : null}
                    </p>
                    <p className="text-sm text-ink-500">
                      {formatClockTime(item.startTime)} –{" "}
                      {formatClockTime(item.endTime)} · {item.hours} h
                    </p>
                    <p className="text-xs text-ink-500">
                      {SOURCE_LABEL[item.source] ?? item.source}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <select
                    className="select flex-1"
                    aria-label={`Instructor for ${item.name}`}
                    value={item.teacher?.id ?? ""}
                    disabled={busyId === item._id || item.cancelled}
                    onChange={(event) => assign(item, event.target.value)}
                  >
                    <option value="">
                      {item.instructor && !item.teacher
                        ? `${item.instructor} (from sync)`
                        : "Needs an instructor"}
                    </option>
                    {instructors.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-ghost border border-slate-200"
                    disabled={busyId === item._id}
                    onClick={() => toggleCancelled(item)}
                  >
                    {item.cancelled ? "Restore" : "Cancel"}
                  </button>
                </div>
                {item.teacher && !item.cancelled ? (
                  <div className="mt-2 space-y-2">
                    {item.coTeachers.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {item.coTeachers.map((person) => (
                          <span
                            key={person.id}
                            className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-1 text-sm text-brand-800"
                          >
                            {person.name}
                            <button
                              type="button"
                              aria-label={`Take ${person.name} off as an instructor`}
                              className="grid h-6 w-6 place-items-center rounded-full hover:bg-brand-100"
                              disabled={busyId === item._id}
                              onClick={() => removeInstructor(item, person)}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <select
                      className="select w-full"
                      aria-label={`Add another instructor to ${item.name}`}
                      value=""
                      disabled={busyId === item._id}
                      onChange={(event) => addInstructor(item, event.target.value)}
                    >
                      <option value="">+ Another instructor</option>
                      {instructors
                        .filter((p) => p.id !== item.teacher?.id && !item.coTeachers.some((c) => c.id === p.id))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </div>
                ) : null}
                {masters.length > 0 && !item.cancelled ? (
                  <div className="mt-3 space-y-2">
                    {item.assistants.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {item.assistants.map((person) => (
                          <span
                            key={person.id}
                            className="inline-flex items-center gap-1 rounded-full bg-navy-50 py-1 pl-3 pr-1 text-sm text-navy-800"
                          >
                            {person.name}
                            <button
                              type="button"
                              aria-label={`Remove ${person.name} as assistant`}
                              className="grid h-6 w-6 place-items-center rounded-full hover:bg-navy-100"
                              disabled={busyId === item._id}
                              onClick={() => removeAssistant(item, person)}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <label className="flex items-center justify-between gap-2 text-sm text-ink-500">
                      <span>
                        Masters spots ({item.assistants.length} of {item.assistantCapacity} taken)
                      </span>
                      <select
                        className="select w-20"
                        aria-label={`Masters spots for ${item.name}`}
                        value={String(item.assistantCapacity)}
                        disabled={busyId === item._id}
                        onChange={(event) => setCapacity(item, event.target.value)}
                      >
                        {Array.from({ length: 11 }, (_, n) => (
                          <option key={n} value={String(n)}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    {item.assistSpotsLeft > 0 ? (
                      <select
                        className="select w-full"
                        aria-label={`Add a Masters Club assistant to ${item.name}`}
                        value=""
                        disabled={busyId === item._id}
                        onChange={(event) => addAssistant(item, event.target.value)}
                      >
                        <option value="">+ Masters Club assistant</option>
                        {masters
                          .filter((m) => !item.assistants.some((a) => a.id === m._id))
                          .map((m) => (
                            <option key={m._id} value={m._id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
