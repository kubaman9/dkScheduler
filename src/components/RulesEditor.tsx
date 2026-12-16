"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type RuleKey = "instructorDropHours" | "mastersDropHours" | "mastersMonthlyAssists" | "mastersMonthlyMax" | "assistantsPerClass";
type Settings = Record<RuleKey, number> & { proposed: RuleKey[]; defaults: Record<RuleKey, number> };

const FIELDS: Array<{ key: RuleKey; label: string; hint: string; max: number }> = [
  {
    key: "instructorDropHours",
    label: "Instructor drop window (hours)",
    hint: "Inside this, instructors ask for cover instead of dropping.",
    max: 336,
  },
  {
    key: "mastersDropHours",
    label: "Masters drop window (hours)",
    hint: "Inside this, a Masters drop needs your approval.",
    max: 336,
  },
  { key: "mastersMonthlyAssists", label: "Masters assists required per month", hint: "Minimum each member owes.", max: 31 },
  { key: "mastersMonthlyMax", label: "Most Masters assists per month", hint: "0 means no cap.", max: 31 },
  { key: "assistantsPerClass", label: "Masters spots per class", hint: "A class can set its own number.", max: 20 },
];

/** Admin form for the scheduling rules, with unconfirmed values marked "proposed". */
export function RulesEditor({ onSaved }: { onSaved?: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState<Record<RuleKey, string>>({} as Record<RuleKey, string>);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  function fill(s: Settings) {
    setSettings(s);
    setForm(Object.fromEntries(FIELDS.map((f) => [f.key, String(s[f.key])])) as Record<RuleKey, string>);
  }

  useEffect(() => {
    void api<Settings>("/api/admin/settings")
      .then(fill)
      .catch((caught) => setError(errorMessage(caught)));
  }, []);

  const changed = settings ? FIELDS.filter((f) => form[f.key] !== String(settings[f.key])) : [];

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!changed.length) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const patch = Object.fromEntries(changed.map((f) => [f.key, form[f.key]]));
      fill(await api<Settings>("/api/admin/settings", { method: "PATCH", json: patch }));
      setNotice("Rules saved. They apply from now on.");
      onSaved?.();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-3 p-4">
      <div>
        <h3 className="font-bold">Scheduling rules</h3>
        <p className="text-sm text-ink-500">
          Values marked proposed come from the requirements doc and still need leadership to confirm them.
        </p>
      </div>
      {FIELDS.map((field) => (
        <div key={field.key}>
          <label className="label flex items-center gap-2" htmlFor={`rule-${field.key}`}>
            {field.label}
            {settings?.proposed.includes(field.key) ? (
              <span className="badge bg-amber-50 text-amber-800">proposed</span>
            ) : null}
          </label>
          <input
            id={`rule-${field.key}`}
            className="input"
            type="number"
            inputMode="numeric"
            min={0}
            max={field.max}
            value={form[field.key] ?? ""}
            onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
          />
          <p className="mt-1 text-xs text-ink-500">{field.hint}</p>
        </div>
      ))}
      {notice ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">{error}</p> : null}
      <button type="submit" className="btn btn-primary w-full justify-center" disabled={saving || !changed.length}>
        {saving ? "Saving…" : changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "Save"}
      </button>
    </form>
  );
}
