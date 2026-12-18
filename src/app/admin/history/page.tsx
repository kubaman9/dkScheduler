"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type Entry = {
  _id: string;
  at: string;
  action: string;
  actorName: string;
  targetName?: string | null;
  classLabel?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
};
type Person = { _id: string; name: string };

const KINDS = [
  { value: "all", label: "All" },
  { value: "teach", label: "Teaching" },
  { value: "coverage", label: "Cover" },
  { value: "assist", label: "Masters" },
  { value: "attendance", label: "Attendance" },
  { value: "class", label: "Classes" },
  { value: "people", label: "People & rules" },
];

const VERBS: Record<string, string> = {
  "teach.signup": "picked up",
  "teach.assign": "assigned",
  "teach.drop": "dropped",
  "teach.unassign": "unassigned",
  "teach.join": "joined as an extra instructor on",
  "teach.leave": "stopped co-teaching",
  "teach.add-extra": "added an extra instructor to",
  "teach.remove-extra": "took an extra instructor off",
  "coverage.request": "asked for cover on",
  "coverage.withdraw": "took back",
  "coverage.accept": "covered",
  "coverage.approve-drop": "released",
  "assist.signup": "signed up to assist",
  "assist.drop": "stopped assisting",
  "assist.drop-request": "asked to drop assisting",
  "assist.drop-approved": "approved a Masters drop on",
  "assist.drop-denied": "kept a Masters member on",
  "attendance.record": "checked attendance for",
  "class.create": "added",
  "class.update": "changed",
  "class.cancel": "cancelled",
  "class.restore": "restored",
  "user.create": "added the account",
  "user.update": "changed the account",
  "settings.update": "changed the rules",
};

function when(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  }).format(new Date(iso));
}

const FIELD_NAMES: Record<string, string> = {
  teacher: "instructor",
  coTeachers: "extra instructors checked",
  extraInstructors: "extra instructors",
  actualMinutes: "minutes taught",
  assistants: "Masters checked",
  assistantCapacity: "Masters spots",
  cancelled: "cancelled",
  role: "role",
  roles: "roles",
  status: "status",
};

function niceClassLabel(label: string | null | undefined): string | null | undefined {
  if (!label) return label;
  return label.replace(/(\d{4})-(\d{2})-(\d{2})/, (_m, y, mo, d) =>
    new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))),
    ),
  );
}

function describe(entry: Entry): string {
  const verb = VERBS[entry.action] ?? entry.action;
  const isPeople = entry.action.startsWith("user.");
  const subject = isPeople ? entry.targetName : niceClassLabel(entry.classLabel);
  const target =
    !isPeople && entry.targetName && entry.targetName !== entry.actorName ? ` (${entry.targetName})` : "";
  return `${entry.actorName} ${verb}${subject ? ` ${subject}` : ""}${target}`;
}

function changes(entry: Entry): string {
  const after = entry.after && typeof entry.after === "object" ? (entry.after as Record<string, unknown>) : null;
  if (!after) return "";
  return Object.entries(after)
    .filter(([, v]) => v !== undefined && v !== null && typeof v !== "object")
    .slice(0, 4)
    .map(([k, v]) => `${FIELD_NAMES[k] ?? k}: ${String(v)}`)
    .join(" · ");
}

export default function AdminHistoryPage() {
  const [kind, setKind] = useState("all");
  const [person, setPerson] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (before?: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ kind, limit: "50" });
        if (person) params.set("person", person);
        if (before) params.set("before", before);
        const result = await api<{ entries: Entry[] }>(`/api/admin/history?${params}`);
        setEntries((old) => (before ? [...old, ...result.entries] : result.entries));
        setMore(result.entries.length === 50);
        setError("");
      } catch (caught) {
        setError(errorMessage(caught));
      } finally {
        setLoading(false);
      }
    },
    [kind, person],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void api<{ users: Person[] }>("/api/admin/users")
      .then((r) => setPeople(r.users))
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">History</h2>
        <p className="text-sm text-ink-500">
          Every sign-up, drop, cover request, attendance check and change, with who did it and when. Nothing is deleted.
        </p>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto no-scrollbar px-4 sm:mx-0 sm:px-0">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => setKind(k.value)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
              kind === k.value ? "bg-navy-800 text-white" : "bg-slate-100 text-ink-700"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>

      <select className="input" value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Person">
        <option value="">Everyone</option>
        {people.map((p) => (
          <option key={p._id} value={p._id}>
            {p.name}
          </option>
        ))}
      </select>

      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {!loading && entries.length === 0 ? <div className="card p-6 text-sm text-ink-500">No changes yet.</div> : null}

      <ul className="card divide-y divide-slate-100">
        {entries.map((entry) => {
          const detail = changes(entry);
          return (
            <li key={entry._id} className="p-3.5">
              <p className="text-sm font-medium leading-snug">{describe(entry)}</p>
              <p className="mt-0.5 text-xs text-ink-500">
                {when(entry.at)}
                {entry.reason ? ` · “${entry.reason}”` : ""}
                {detail ? ` · ${detail}` : ""}
              </p>
            </li>
          );
        })}
      </ul>

      {more ? (
        <button
          type="button"
          className="btn btn-ghost w-full justify-center"
          disabled={loading}
          onClick={() => void load(entries[entries.length - 1]?.at)}
        >
          {loading ? "Loading…" : "Show older"}
        </button>
      ) : null}
    </div>
  );
}
