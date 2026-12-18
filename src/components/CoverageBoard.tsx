"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type Status = "attention" | "open" | "cover" | "drop" | "check" | "all";
type Kind = "all" | "teach" | "assist";

type Item = {
  _id: string;
  name: string;
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  ended: boolean;
  teacher: { id: string; name: string } | null;
  coTeachers: Array<{ id: string; name: string; status: string | null }>;
  coverageRequest: { name: string; reason: string; urgent: boolean; requestedAt: string } | null;
  assistants: Array<{ id: string; name: string; status: string | null }>;
  assistantCapacity: number;
  dropRequests: Array<{ userId: string; name: string; reason: string; requestedAt: string }>;
  attendance: { teacher: string | null; actualMinutes: number | null; checkedAt: string; note: string } | null;
  flags: string[];
  status: string;
};
type Summary = { open: number; cover: number; drop: number; check: number };
type Data = { from: string; to: string; summary: Summary; items: Item[] };
type Person = { _id: string; name: string };
type Instructor = { id: string; name: string };

const STATUS_CHIPS: Array<{ value: Status; label: string; key?: keyof Summary }> = [
  { value: "attention", label: "Needs attention" },
  { value: "cover", label: "Cover asked", key: "cover" },
  { value: "open", label: "No instructor", key: "open" },
  { value: "drop", label: "Late drops", key: "drop" },
  { value: "check", label: "Check attendance", key: "check" },
  { value: "all", label: "Everything" },
];

const RANGES = [
  { value: "default", label: "Past week + next 2" },
  { value: "week", label: "Next 7 days" },
  { value: "past", label: "Past 14 days" },
];

function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function badgeClass(status: string): string {
  if (status === "Absence reported" || status === "No-show" || status === "Needs an instructor") return "bg-brand-100 text-brand-800";
  if (status === "Coverage requested" || status === "Needs attendance check" || status === "Ran without an instructor")
    return "bg-amber-50 text-amber-800";
  if (status === "Completed") return "bg-emerald-50 text-emerald-700";
  return "bg-navy-50 text-navy-700";
}

export function CoverageBoard({ initialStatus }: { initialStatus: Status }) {
  const [status, setStatus] = useState<Status>(initialStatus);
  const [kind, setKind] = useState<Kind>("all");
  const [range, setRange] = useState("default");
  const [person, setPerson] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status, type: kind });
      if (person) params.set("person", person);
      if (range !== "default") {
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
        if (range === "week") {
          params.set("from", today);
          params.set("to", addDays(today, 6));
        } else {
          params.set("from", addDays(today, -14));
          params.set("to", today);
        }
      }
      setData(await api<Data>(`/api/admin/coverage?${params}`));
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [status, kind, person, range]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void api<{ users: Person[] }>("/api/admin/users?active=true")
      .then((r) => setPeople(r.users))
      .catch(() => undefined);
    void api<{ instructors: Instructor[] }>("/api/instructors")
      .then((r) => setInstructors(r.instructors))
      .catch(() => undefined);
  }, []);

  async function run(key: string, action: () => Promise<unknown>, done: string) {
    setBusy(key);
    setNotice("");
    setError("");
    try {
      await action();
      setNotice(done);
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  const summary = data?.summary;
  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">Coverage</h2>
        <p className="text-sm text-ink-500">
          Teaching shifts and Masters Club spots in one place: cover requests, open classes, late drops and attendance
          checks. Hours and Masters credit count once attendance is confirmed.
        </p>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto no-scrollbar px-4 sm:mx-0 sm:px-0">
        {STATUS_CHIPS.map((chip) => {
          const count = chip.key && summary ? summary[chip.key] : null;
          const active = status === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              onClick={() => setStatus(chip.value)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                active ? "bg-navy-800 text-white" : "bg-slate-100 text-ink-700"
              }`}
            >
              {chip.label}
              {count ? (
                <span className={`ml-1.5 rounded-full px-1.5 text-xs ${active ? "bg-white/20" : "bg-brand-500 text-white"}`}>
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <select className="input" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Dates">
          {RANGES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Type">
          <option value="all">Teach + assist</option>
          <option value="teach">Teaching</option>
          <option value="assist">Masters assists</option>
        </select>
        <select className="input" value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Person">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {notice ? <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading && !data ? <p className="text-sm text-ink-500">Loading…</p> : null}
      {data && items.length === 0 ? (
        <div className="card p-6 text-sm text-ink-500">
          {status === "attention" ? "Nothing needs you right now." : "No classes match these filters."}
        </div>
      ) : null}

      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item._id} className="card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold leading-tight">{item.name}</p>
                <p className="text-sm text-ink-500">
                  {shortDate(item.date)} · {formatClockTime(item.startTime)}–{formatClockTime(item.endTime)}
                </p>
              </div>
              <span className={`badge shrink-0 ${badgeClass(item.status)}`}>{item.status}</span>
            </div>

            <p className="mt-2 text-sm">
              <span className="text-ink-500">{item.coTeachers.length ? "Instructors: " : "Instructor: "}</span>
              <span className="font-medium">
                {item.teacher?.name ?? "Nobody yet"}
                {item.coTeachers.length ? `, ${item.coTeachers.map((c) => c.name).join(", ")}` : ""}
              </span>
            </p>
            {item.assistants.length > 0 || kind === "assist" ? (
              <p className="text-sm">
                <span className="text-ink-500">Masters ({item.assistants.length}/{item.assistantCapacity}): </span>
                {item.assistants.length ? item.assistants.map((a) => a.name).join(", ") : "none"}
              </p>
            ) : null}

            {item.coverageRequest ? (
              <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-semibold">
                  {item.coverageRequest.urgent ? "Absence reported" : "Cover requested"} by {item.coverageRequest.name}
                </p>
                {item.coverageRequest.reason ? <p>“{item.coverageRequest.reason}”</p> : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  <AssignSelect
                    instructors={instructors.filter((i) => i.id !== item.teacher?.id)}
                    disabled={busy === item._id}
                    onPick={(teacherId, name) =>
                      run(
                        item._id,
                        () => api(`/api/classes/${item._id}/teach`, { method: "POST", json: { teacherId } }),
                        `${name} now teaches ${item.name}.`,
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === item._id}
                    onClick={() =>
                      run(
                        item._id,
                        () => api(`/api/classes/${item._id}/coverage`, { method: "POST", json: { action: "approve-drop" } }),
                        item.coTeachers.length
                          ? `${item.coTeachers[0].name} leads ${item.name} now.`
                          : `${item.name} is open now, so anyone can pick it up.`,
                      )
                    }
                  >
                    Release to open
                  </button>
                </div>
              </div>
            ) : null}

            {!item.teacher && !item.ended ? (
              <div className="mt-3">
                <AssignSelect
                  instructors={instructors}
                  disabled={busy === item._id}
                  onPick={(teacherId, name) =>
                    run(
                      item._id,
                      () => api(`/api/classes/${item._id}/teach`, { method: "POST", json: { teacherId } }),
                      `${name} now teaches ${item.name}.`,
                    )
                  }
                />
              </div>
            ) : null}

            {item.dropRequests.map((req) => (
              <div key={req.userId} className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-semibold">{req.name} asked to drop this assist</p>
                {req.reason ? <p>“{req.reason}”</p> : null}
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy === item._id}
                    onClick={() =>
                      run(
                        item._id,
                        () =>
                          api(`/api/classes/${item._id}/assist`, {
                            method: "PATCH",
                            json: { userId: req.userId, decision: "approve" },
                          }),
                        `${req.name} is off ${item.name}.`,
                      )
                    }
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === item._id}
                    onClick={() =>
                      run(
                        item._id,
                        () =>
                          api(`/api/classes/${item._id}/assist`, {
                            method: "PATCH",
                            json: { userId: req.userId, decision: "deny" },
                          }),
                        `${req.name} stays on ${item.name}.`,
                      )
                    }
                  >
                    Keep them on
                  </button>
                </div>
              </div>
            ))}

            {item.attendance ? (
              <p className="mt-2 text-xs text-ink-500">
                Checked: instructor {item.attendance.teacher ?? "not recorded"}
                {item.coTeachers.length
                  ? `, ${item.coTeachers.map((c) => `${c.name} ${c.status ?? "not recorded"}`).join(", ")}`
                  : ""}
                {item.attendance.actualMinutes != null ? `, ${item.attendance.actualMinutes} min` : ""}
                {item.attendance.note ? ` · ${item.attendance.note}` : ""}
              </p>
            ) : null}

            {item.ended && (item.teacher || item.coTeachers.length || item.assistants.length) ? (
              checking === item._id ? (
                <AttendanceForm
                  item={item}
                  busy={busy === item._id}
                  onCancel={() => setChecking(null)}
                  onSave={(payload) =>
                    run(
                      item._id,
                      async () => {
                        await api(`/api/admin/classes/${item._id}/attendance`, { method: "PUT", json: payload });
                        setChecking(null);
                      },
                      `Attendance saved for ${item.name}.`,
                    )
                  }
                />
              ) : (
                <button
                  type="button"
                  className={`mt-3 w-full justify-center ${item.attendance ? "btn btn-ghost" : "btn btn-blue"}`}
                  onClick={() => setChecking(item._id)}
                >
                  {item.attendance ? "Edit attendance" : "Check attendance"}
                </button>
              )
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AssignSelect({
  instructors,
  disabled,
  onPick,
}: {
  instructors: Instructor[];
  disabled: boolean;
  onPick: (id: string, name: string) => void;
}) {
  return (
    <select
      className="input max-w-xs"
      value=""
      disabled={disabled}
      aria-label="Assign an instructor"
      onChange={(e) => {
        const pick = instructors.find((i) => i.id === e.target.value);
        if (pick) onPick(pick.id, pick.name);
      }}
    >
      <option value="">Assign an instructor…</option>
      {instructors.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name}
        </option>
      ))}
    </select>
  );
}

type AttendancePayload = {
  teacher: string | null;
  actualMinutes: number | null;
  coTeachers: Array<{ userId: string; status: string }>;
  assistants: Array<{ userId: string; status: string }>;
  note: string;
};

const CHOICES = [
  { value: "attended", label: "Here" },
  { value: "no-show", label: "No-show" },
  { value: "excused", label: "Excused" },
];

function Choice({ value, onChange }: { value: string | null; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-1">
      {CHOICES.map((c) => (
        <button
          key={c.value}
          type="button"
          onClick={() => onChange(c.value)}
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
            value === c.value ? "bg-navy-800 text-white" : "bg-slate-100 text-ink-700"
          }`}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}


function AttendanceForm({
  item,
  busy,
  onCancel,
  onSave,
}: {
  item: Item;
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: AttendancePayload) => void;
}) {
  const scheduledMinutes = Math.round(item.hours * 60);
  const [teacher, setTeacher] = useState<string | null>(item.attendance?.teacher ?? (item.teacher ? "attended" : null));
  const [minutes, setMinutes] = useState(String(item.attendance?.actualMinutes ?? scheduledMinutes));
  const [coTeachers, setCoTeachers] = useState<Record<string, string>>(
    Object.fromEntries(item.coTeachers.map((c) => [c.id, c.status ?? "attended"])),
  );
  const anyInstructorHere = teacher === "attended" || Object.values(coTeachers).includes("attended");
  const [assistants, setAssistants] = useState<Record<string, string>>(
    Object.fromEntries(item.assistants.map((a) => [a.id, a.status ?? "attended"])),
  );
  const [note, setNote] = useState(item.attendance?.note ?? "");

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-slate-200 p-3">
      {item.teacher ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{item.teacher.name}</span>
            <Choice value={teacher} onChange={setTeacher} />
          </div>
          {item.coTeachers.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{c.name}</span>
              <Choice value={coTeachers[c.id]} onChange={(v) => setCoTeachers({ ...coTeachers, [c.id]: v })} />
            </div>
          ))}
          {anyInstructorHere ? (
            <label className="flex items-center justify-between gap-2 text-sm">
              <span className="text-ink-500">Minutes taught (scheduled {scheduledMinutes})</span>
              <input
                className="input w-24"
                type="number"
                inputMode="numeric"
                min={0}
                max={1440}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
          ) : null}
        </div>
      ) : null}
      {item.assistants.map((a) => (
        <div key={a.id} className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{a.name}</span>
          <Choice value={assistants[a.id]} onChange={(v) => setAssistants({ ...assistants, [a.id]: v })} />
        </div>
      ))}
      <input className="input" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary flex-1 justify-center"
          disabled={busy}
          onClick={() =>
            onSave({
              teacher: item.teacher ? teacher : null,
              actualMinutes: item.teacher && anyInstructorHere && minutes !== "" ? Number(minutes) : null,
              coTeachers: Object.entries(coTeachers).map(([userId, status]) => ({ userId, status })),
              assistants: Object.entries(assistants).map(([userId, status]) => ({ userId, status })),
              note,
            })
          }
        >
          {busy ? "Saving…" : "Save attendance"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
