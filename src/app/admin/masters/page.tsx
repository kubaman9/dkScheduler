"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type Line = { id: string; name: string; date: string; startTime: string; done: boolean };
type Member = {
  userId: string;
  name: string;
  email: string;
  done: number;
  upcoming: number;
  required: number;
  met: boolean;
  onTrack: boolean;
  lines: Line[];
};
type MastersData = { month: string; label: string; required: number; members: Member[] };

export default function AdminMastersPage() {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<MastersData | null>(null);
  const [requiredInput, setRequiredInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api<MastersData>(`/api/masters?offset=${offset}`);
      setData(result);
      setRequiredInput(String(result.required));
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

  async function saveRequired(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const result = await api<{ mastersMonthlyAssists: number }>("/api/admin/settings", {
        method: "PATCH",
        json: { mastersMonthlyAssists: requiredInput },
      });
      setNotice(
        `Masters Club members now assist ${result.mastersMonthlyAssists} class${result.mastersMonthlyAssists === 1 ? "" : "es"} a month.`,
      );
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  const members = data?.members ?? [];
  const short = members.filter((m) => !m.onTrack).length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">Masters Club</h2>
        <p className="text-sm text-ink-500">
          Masters Club members assist a set number of classes each month. They sign up from Classes, or you can add
          them to a class from the Classes tab.
        </p>
      </div>

      <form onSubmit={saveRequired} className="card flex items-end gap-3 p-4">
        <div className="min-w-0 flex-1">
          <label className="label" htmlFor="masters-required">
            Classes to assist each month
          </label>
          <input
            id="masters-required"
            className="input"
            type="number"
            inputMode="numeric"
            min={0}
            max={31}
            value={requiredInput}
            onChange={(event) => setRequiredInput(event.target.value)}
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={saving || !data || requiredInput === String(data.required)}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </form>

      <div className="flex gap-2">
        {[
          { value: 0, label: "This month" },
          { value: -1, label: "Last month" },
        ].map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setOffset(option.value)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
              offset === option.value ? "bg-navy-800 text-white" : "bg-slate-100 text-ink-700"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {notice ? <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading && !data ? <p className="text-sm text-ink-500">Loading…</p> : null}

      {data ? (
        <p className="text-sm text-ink-500">
          {data.label} · {members.length} member{members.length === 1 ? "" : "s"}
          {short > 0 ? ` · ${short} short` : ""}
        </p>
      ) : null}

      {data && members.length === 0 ? (
        <div className="card p-6 text-sm text-ink-500">
          No Masters Club members yet.{" "}
          <Link href="/admin/users" className="font-semibold text-brand-700">
            Add one from People
          </Link>
          .
        </div>
      ) : null}

      <ul className="space-y-2">
        {members.map((member) => {
          const pct = member.required > 0 ? Math.min(100, Math.round((member.done / member.required) * 100)) : 100;
          const finalStatus = member.met
            ? { text: "Done", cls: "bg-emerald-50 text-emerald-700" }
            : offset === 0 && member.onTrack
              ? { text: "Signed up", cls: "bg-navy-50 text-navy-700" }
              : { text: "Short", cls: "bg-amber-50 text-amber-700" };
          return (
            <li key={member.userId} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold leading-tight">{member.name}</p>
                  <p className="truncate text-sm text-ink-500">{member.email}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${finalStatus.cls}`}>
                  {finalStatus.text}
                </span>
              </div>
              <p className="mt-3 text-sm">
                <span className="font-semibold">
                  {member.done} of {member.required}
                </span>{" "}
                assisted{member.upcoming > 0 ? ` · ${member.upcoming} more signed up` : ""}
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
              </div>
              {member.lines.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="mt-3 text-sm font-semibold text-brand-700"
                    onClick={() => setOpenId(openId === member.userId ? null : member.userId)}
                  >
                    {openId === member.userId ? "Hide classes" : `Show classes (${member.lines.length})`}
                  </button>
                  {openId === member.userId ? (
                    <ul className="mt-2 divide-y divide-slate-100">
                      {member.lines.map((line) => (
                        <li key={line.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                          <span className="min-w-0">
                            <span className="block font-medium leading-tight">{line.name}</span>
                            <span className="text-ink-500">
                              {line.date} · {formatClockTime(line.startTime)}
                            </span>
                          </span>
                          <span className={`shrink-0 text-xs ${line.done ? "text-emerald-700" : "text-ink-500"}`}>
                            {line.done ? "Assisted" : "Signed up"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
