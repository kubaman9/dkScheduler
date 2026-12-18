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
  hours: number;
  cancelled: boolean;
  teacher: { id: string; name: string } | null;
  teaching: boolean;
  coTeachers: Array<{ id: string; name: string }>;
  coTeaching: boolean;
  assistants: Array<{ id: string; name: string }>;
  assisting: boolean;
  assistSpotsLeft: number;
  coverage: { requestedBy: string; reason: string; urgent: boolean } | null;
  dropPending: boolean;
  insideTeachWindow: boolean;
  insideAssistWindow: boolean;
};

type MyAssists = {
  label: string;
  required: number;
  members: Array<{ done: number; awaitingCheck: number; upcoming: number }>;
};

type Instructor = { id: string; name: string; role: string };

type Mode = "teach" | "assist";

const FILTERS = {
  teach: [
    { key: "open", label: "Needs instructor" },
    { key: "mine", label: "Mine" },
    { key: "all", label: "All" },
  ],
  assist: [
    { key: "open", label: "Open to assist" },
    { key: "mine", label: "Assisting" },
    { key: "all", label: "All" },
  ],
} as const;

type FilterKey = "open" | "mine" | "all";

type FormState = { id: string; kind: "cover" | "drop"; reason: string; urgent: boolean } | null;

/**
 * Where instructors pick up classes and Masters Club members pick assists.
 * Close to a class, dropping turns into asking: instructors ask for cover and
 * stay on the shift until someone takes it; members ask an admin to let them off.
 */
export function TeachBoard({ mode }: { mode: Mode }) {
  const { data: session } = useSession();
  const roles = session?.user?.roles ?? (session?.user?.role ? [session.user.role] : []);
  const isAdmin = roles.includes("admin");
  const assistMode = mode === "assist";
  const [myAssists, setMyAssists] = useState<MyAssists | null>(null);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [filter, setFilter] = useState<FilterKey>("open");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(null);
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

  const loadAssists = useCallback(async () => {
    try {
      setMyAssists(await api<MyAssists>("/api/masters?scope=me"));
    } catch {
      setMyAssists(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (assistMode) void loadAssists();
  }, [assistMode, loadAssists]);

  useEffect(() => {
    if (!isAdmin || assistMode) return;
    api<{ instructors: Instructor[] }>("/api/instructors")
      .then((result) => setInstructors(result.instructors))
      .catch(() => setInstructors([]));
  }, [isAdmin, assistMode]);

  const isOpen = useCallback(
    (c: ClassItem) =>
      assistMode ? !c.assisting && c.assistSpotsLeft > 0 : !c.teacher || (Boolean(c.coverage) && !c.teaching),
    [assistMode],
  );
  const isMine = useCallback(
    (c: ClassItem) => (assistMode ? c.assisting : c.teaching || c.coTeaching),
    [assistMode],
  );

  const counts = useMemo(
    () => ({
      open: classes.filter(isOpen).length,
      mine: classes.filter(isMine).length,
      all: classes.length,
    }),
    [classes, isOpen, isMine],
  );

  const grouped = useMemo(() => {
    const shown = classes.filter((c) => (filter === "open" ? isOpen(c) : filter === "mine" ? isMine(c) : true));
    const map = new Map<string, ClassItem[]>();
    for (const item of shown) {
      if (!map.has(item.date)) map.set(item.date, []);
      map.get(item.date)!.push(item);
    }
    return [...map.entries()];
  }, [classes, filter, isOpen, isMine]);

  async function run(item: ClassItem, action: () => Promise<unknown>, message: string | ((r: unknown) => string)) {
    setBusyId(item._id);
    setError("");
    setNotice("");
    try {
      const result = await action();
      setNotice(typeof message === "function" ? message(result) : message);
      setForm(null);
      await load();
      if (assistMode) await loadAssists();
    } catch (caught) {
      setError(errorMessage(caught));
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const post = (url: string, json: unknown) => api(url, { method: "POST", json });

  const teach = (item: ClassItem) =>
    run(item, () => post(`/api/classes/${item._id}/teach`, {}), `You're teaching ${item.name}.`);

  const drop = (item: ClassItem) =>
    run(
      item,
      () => api<{ teacher?: { name: string } | null }>(`/api/classes/${item._id}/teach`, { method: "DELETE" }),
      (result) => {
        const next = (result as { teacher?: { name: string } | null })?.teacher;
        return next ? `You're off ${item.name}. ${next.name} leads it now.` : `${item.name} is open again.`;
      },
    );

  const teachToo = (item: ClassItem) =>
    run(
      item,
      () => post(`/api/classes/${item._id}/teach`, { as: "extra" }),
      `You're teaching ${item.name} with ${joinNames([item.teacher?.name ?? "the lead", ...item.coTeachers.map((c) => c.name)])}.`,
    );

  const leave = (item: ClassItem) =>
    run(item, () => api(`/api/classes/${item._id}/teach`, { method: "DELETE" }), `You're off ${item.name}.`);

  const addExtra = (item: ClassItem, teacherId: string) => {
    const name = instructors.find((i) => i.id === teacherId)?.name ?? "them";
    return run(
      item,
      () => post(`/api/classes/${item._id}/teach`, { teacherId, as: "extra" }),
      `Added ${name} to ${item.name}.`,
    );
  };

  const removeExtra = (item: ClassItem, person: { id: string; name: string }) =>
    run(
      item,
      () => api(`/api/classes/${item._id}/teach?userId=${encodeURIComponent(person.id)}`, { method: "DELETE" }),
      `Took ${person.name} off ${item.name}.`,
    );

  const askCover = (item: ClassItem, reason: string, urgent: boolean) =>
    run(
      item,
      () => post(`/api/classes/${item._id}/coverage`, { action: "request", reason, urgent }),
      urgent
        ? `Admins can see you can't make ${item.name}. You're still on it until someone covers or an admin approves.`
        : `Cover requested for ${item.name}. You're still on it until someone takes it.`,
    );

  const withdrawCover = (item: ClassItem) =>
    run(item, () => post(`/api/classes/${item._id}/coverage`, { action: "withdraw" }), `You're back on ${item.name} as normal.`);

  const acceptCover = (item: ClassItem) =>
    run(item, () => post(`/api/classes/${item._id}/coverage`, { action: "accept" }), `You're covering ${item.name}.`);

  const assist = (item: ClassItem) =>
    run(item, () => post(`/api/classes/${item._id}/assist`, {}), `You're assisting ${item.name}.`);

  const stopAssisting = (item: ClassItem, reason = "") =>
    run(
      item,
      () =>
        api<{ dropPending?: boolean }>(
          `/api/classes/${item._id}/assist${reason ? `?reason=${encodeURIComponent(reason)}` : ""}`,
          { method: "DELETE" },
        ),
      (result) =>
        (result as { dropPending?: boolean })?.dropPending
          ? `Asked to drop ${item.name}. You're still on it until an admin approves.`
          : `You're no longer assisting ${item.name}.`,
    );

  const assign = (item: ClassItem, teacherId: string) => {
    if (!teacherId) return drop(item);
    const name = instructors.find((i) => i.id === teacherId)?.name ?? "them";
    return run(item, () => post(`/api/classes/${item._id}/teach`, { teacherId }), `Assigned ${name} to ${item.name}.`);
  };

  function actionFor(item: ClassItem) {
    const busy = busyId === item._id;
    if (new Date(item.startsAt).getTime() <= Date.now()) {
      return <span className="text-xs font-semibold text-ink-500">Under way</span>;
    }
    if (assistMode) {
      if (item.assisting) {
        if (item.dropPending) return <span className="badge bg-amber-100 text-amber-800">Drop asked</span>;
        if (item.insideAssistWindow) {
          return (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => setForm({ id: item._id, kind: "drop", reason: "", urgent: false })}
            >
              Ask to drop
            </button>
          );
        }
        return (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => stopAssisting(item)}>
            Stop
          </button>
        );
      }
      if (item.assistSpotsLeft > 0) {
        return (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => assist(item)}>
            Assist
          </button>
        );
      }
      return <span className="text-xs text-ink-500">Full</span>;
    }
    if (!item.teacher) {
      return (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => teach(item)}>
          Teach this
        </button>
      );
    }
    if (item.teaching) {
      if (item.coverage) {
        return (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => withdrawCover(item)}>
            Take back
          </button>
        );
      }
      if (item.insideTeachWindow) {
        return (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => setForm({ id: item._id, kind: "cover", reason: "", urgent: false })}
          >
            Ask for cover
          </button>
        );
      }
      return (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => drop(item)}>
          Drop
        </button>
      );
    }
    if (item.coTeaching) {
      return (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => leave(item)}>
          Leave
        </button>
      );
    }
    if (item.coverage) {
      return (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => acceptCover(item)}>
          Cover this
        </button>
      );
    }
    return (
      <button type="button" className="btn btn-blue" disabled={busy} onClick={() => teachToo(item)}>
        Teach too
      </button>
    );
  }

  return (
    <div className="space-y-4">
      {assistMode && myAssists ? <AssistProgress data={myAssists} /> : null}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {FILTERS[mode].map((option) => (
          <button
            key={option.key}
            type="button"
            onClick={() => setFilter(option.key)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
              filter === option.key ? "bg-navy-800 text-white" : "bg-slate-100 text-ink-700"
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
            ? assistMode
              ? "No classes in the next two weeks have an assistant spot open."
              : "Every class in the next two weeks has an instructor, and nobody needs cover."
            : filter === "mine"
              ? assistMode
                ? "You aren't assisting anything in the next two weeks yet."
                : "You aren't teaching anything in the next two weeks yet."
              : "No classes in the next two weeks."}
        </div>
      ) : null}

      {grouped.map(([date, items]) => (
        <section key={date} className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-500">{formatDay(date)}</h2>
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item._id}
                className={`card p-4 ${item.coverage && !assistMode ? "border-brand-200" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold leading-tight">{item.name}</p>
                    <p className="text-sm text-ink-500">
                      {formatClockTime(item.startTime)} – {formatClockTime(item.endTime)} · {item.hours} h
                    </p>
                    <p className="mt-1 text-sm">{teacherLine(item, session?.user?.id)}</p>
                    {item.coverage && !assistMode && item.coverage.reason ? (
                      <p className="text-xs text-ink-500">&ldquo;{item.coverage.reason}&rdquo;</p>
                    ) : null}
                    {item.assistants.length > 0 ? (
                      <p className={`text-sm ${item.assisting ? "font-semibold text-emerald-700" : "text-ink-500"}`}>
                        {assistLine(item, session?.user?.id)}
                      </p>
                    ) : null}
                    {assistMode && item.dropPending ? (
                      <p className="text-xs text-amber-800">You&rsquo;re still on this until an admin approves.</p>
                    ) : null}
                  </div>
                  <div className="shrink-0">{actionFor(item)}</div>
                </div>

                {form?.id === item._id ? (
                  <form
                    className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (form.kind === "cover") void askCover(item, form.reason, form.urgent);
                      else void stopAssisting(item, form.reason || "Late drop");
                    }}
                  >
                    <p className="text-sm font-semibold">
                      {form.kind === "cover"
                        ? "This class is close, so you stay on it until another instructor covers or an admin approves."
                        : "This class is close, so an admin needs to approve the drop. You stay on it until then."}
                    </p>
                    <label className="label" htmlFor={`reason-${item._id}`}>
                      Reason (optional)
                    </label>
                    <input
                      id={`reason-${item._id}`}
                      className="input"
                      maxLength={500}
                      value={form.reason}
                      onChange={(event) => setForm({ ...form, reason: event.target.value })}
                      placeholder={form.kind === "cover" ? "e.g. family event" : "e.g. exam that day"}
                    />
                    {form.kind === "cover" ? (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={form.urgent}
                          onChange={(event) => setForm({ ...form, urgent: event.target.checked })}
                        />
                        It&rsquo;s an emergency or I&rsquo;m running late
                      </label>
                    ) : null}
                    <div className="flex gap-2">
                      <button type="submit" className="btn btn-primary flex-1" disabled={busyId === item._id}>
                        {form.kind === "cover" ? "Ask for cover" : "Ask to drop"}
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : null}

                {isAdmin && !assistMode && instructors.length > 0 ? (
                  <div className="mt-3 space-y-2 text-sm">
                    <label className="flex items-center gap-2">
                      <span className="w-12 shrink-0 text-ink-500">Lead</span>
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
                    {item.teacher ? (
                      <ExtraInstructors
                        item={item}
                        instructors={instructors}
                        busy={busyId === item._id}
                        onAdd={(id) => addExtra(item, id)}
                        onRemove={(person) => removeExtra(item, person)}
                      />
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

function teacherLine(item: ClassItem, viewerId?: string) {
  if (!item.teacher) return <span className="font-semibold text-amber-700">Needs an instructor</span>;
  if (item.coverage) {
    const label = item.coverage.urgent ? "can't make it" : "asked for cover";
    return item.teaching ? (
      <span className="font-semibold text-brand-700">You {label}. You&rsquo;re still on it.</span>
    ) : (
      <span className="font-semibold text-brand-700">
        {item.teacher.name} {label}
      </span>
    );
  }
  const extras = item.coTeachers.map((c) => c.name);
  if (item.teaching) {
    return (
      <span className="font-semibold text-emerald-700">
        {extras.length ? `You're leading, with ${joinNames(extras)}` : "You're teaching"}
      </span>
    );
  }
  if (item.coTeaching) {
    const others = item.coTeachers.filter((c) => c.id !== viewerId).map((c) => c.name);
    return (
      <span className="font-semibold text-emerald-700">
        You&rsquo;re teaching with {joinNames([item.teacher.name, ...others])}
      </span>
    );
  }
  return (
    <span className="text-ink-700">
      Taught by {joinNames([item.teacher.name, ...extras])}
    </span>
  );
}

/** Lists the extra instructors with a remove button each, plus a picker to add one. */
function ExtraInstructors({
  item,
  instructors,
  busy,
  onAdd,
  onRemove,
}: {
  item: ClassItem;
  instructors: Instructor[];
  busy: boolean;
  onAdd: (id: string) => void;
  onRemove: (person: { id: string; name: string }) => void;
}) {
  const onClass = new Set([item.teacher?.id, ...item.coTeachers.map((c) => c.id)]);
  const free = instructors.filter((p) => !onClass.has(p.id));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-12 shrink-0 text-ink-500">Also</span>
      {item.coTeachers.map((person) => (
        <span key={person.id} className="inline-flex items-center gap-1 rounded-full bg-navy-50 py-1 pl-3 pr-1 text-navy-800">
          {person.name}
          <button
            type="button"
            className="rounded-full px-1.5 text-base leading-none text-navy-800 hover:bg-navy-100"
            aria-label={`Take ${person.name} off this class`}
            disabled={busy}
            onClick={() => onRemove(person)}
          >
            ×
          </button>
        </span>
      ))}
      {free.length > 0 ? (
        <select
          className="select w-auto py-1.5"
          value=""
          disabled={busy}
          aria-label="Add another instructor"
          onChange={(event) => {
            if (event.target.value) onAdd(event.target.value);
          }}
        >
          <option value="">+ Add instructor</option>
          {free.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function assistLine(item: ClassItem, viewerId?: string): string {
  const others = item.assistants.filter((a) => a.id !== viewerId).map((a) => a.name);
  if (item.assisting) return others.length ? `You're assisting with ${others.join(", ")}` : "You're assisting";
  return `Assisting: ${others.join(", ")}`;
}

function AssistProgress({ data }: { data: MyAssists }) {
  const me = data.members[0];
  if (!me) return null;
  const left = Math.max(0, data.required - me.done - me.awaitingCheck - me.upcoming);
  const pct = data.required > 0 ? Math.min(100, Math.round((me.done / data.required) * 100)) : 100;
  return (
    <div className="card p-4">
      <p className="text-sm font-semibold">
        {data.label}: {me.done} of {data.required} confirmed
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-ink-500">
        {me.awaitingCheck > 0 ? `${me.awaitingCheck} waiting for an admin to confirm. ` : ""}
        {me.upcoming > 0 ? `${me.upcoming} more signed up. ` : ""}
        {left > 0
          ? `Pick ${left} more class${left === 1 ? "" : "es"} to assist this month.`
          : me.done >= data.required
            ? "You've met this month's requirement."
            : "You're signed up for enough classes this month."}
      </p>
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
