"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, errorMessage } from "@/lib/client";
import { formatClockTime } from "@/lib/time";

type RosterEntry = {
  signupId: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  status: "booked" | "waitlisted";
  position: number | null;
  overrideCapacity: boolean;
  bookedAt: string;
};

type RosterResponse = {
  class: {
    _id: string;
    name: string;
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    instructor: string;
    maxCapacity: number;
    capacityOverridden: boolean;
    waitlistEnabled: boolean;
    cancelled: boolean;
    source: string;
    booked: number;
    waitlisted: number;
    spotsLeft: number;
  };
  roster: RosterEntry[];
};

type DirectoryUser = { _id: string; name: string; email: string; active: boolean };

export default function AdminClassRosterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<RosterResponse | null>(null);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [memberQuery, setMemberQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState("");
  const [override, setOverride] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<RosterResponse>(`/api/classes/${id}/roster`));
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ limit: "25", active: "true" });
        if (memberQuery.trim()) params.set("search", memberQuery.trim());
        const result = await api<{ users: DirectoryUser[] }>(`/api/admin/users?${params.toString()}`);
        setDirectory(result.users);
      } catch {
        // Directory lookup is a convenience; roster still works without it.
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [memberQuery]);

  async function addMember() {
    if (!selectedUser) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await api<{ status: string; position?: number }>("/api/signups", {
        method: "POST",
        json: { classId: id, userId: selectedUser, overrideCapacity: override },
      });
      setNotice(result.status === "booked" ? "Added to the roster." : `Added to the waitlist at #${result.position}.`);
      setSelectedUser("");
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(entry: RosterEntry) {
    setBusy(true);
    try {
      const result = await api<{ promotedFromWaitlist: number }>(`/api/signups/${entry.signupId}`, {
        method: "DELETE",
      });
      setNotice(
        `Removed ${entry.name}.` +
          (result.promotedFromWaitlist ? ` Promoted ${result.promotedFromWaitlist} from the waitlist.` : ""),
      );
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <p className="text-sm text-ink-500">Loading roster…</p>;
  if (!data) return <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p>;

  const session = data.class;

  return (
    <div className="space-y-5">
      <Link href="/admin/classes" className="text-sm font-semibold text-ink-500">
        ← All classes
      </Link>

      <header className="card p-5">
        <h2 className="text-lg font-bold">{session.name}</h2>
        <p className="text-sm text-ink-500">
          {session.date} · {formatClockTime(session.startTime)}–{formatClockTime(session.endTime)}
          {session.location ? ` · ${session.location}` : ""}
          {session.instructor ? ` · ${session.instructor}` : ""}
        </p>
        <p className="mt-2 text-sm">
          <strong>{session.booked}</strong> booked / {session.maxCapacity} capacity · {session.waitlisted} waitlisted ·{" "}
          {session.spotsLeft} spot(s) left
          {session.cancelled ? <span className="ml-2 badge bg-brand-100 text-brand-700">cancelled</span> : null}
        </p>
      </header>

      {notice ? <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}

      <section className="card space-y-3 p-5">
        <h3 className="font-bold">Add a member</h3>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="member-search">
              Search
            </label>
            <input
              id="member-search"
              className="input"
              placeholder="Name or email"
              value={memberQuery}
              onChange={(event) => setMemberQuery(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="member-select">
              Member
            </label>
            <select
              id="member-select"
              className="select"
              value={selectedUser}
              onChange={(event) => setSelectedUser(event.target.value)}
            >
              <option value="">Choose…</option>
              {directory.map((user) => (
                <option key={user._id} value={user._id}>
                  {user.name} ({user.email})
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-primary" disabled={busy || !selectedUser} onClick={addMember}>
            Add
          </button>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-700">
          <input type="checkbox" checked={override} onChange={(event) => setOverride(event.target.checked)} />
          Seat them even if the class is full (override capacity)
        </label>
      </section>

      <section className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Contact</th>
              <th>Status</th>
              <th>Booked</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.roster.map((entry) => (
              <tr key={entry.signupId}>
                <td className="font-medium">{entry.name}</td>
                <td className="text-ink-500">
                  {entry.email}
                  {entry.phone ? ` · ${entry.phone}` : ""}
                </td>
                <td>
                  <span
                    className={`badge ${
                      entry.status === "booked" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {entry.status}
                    {entry.position ? ` #${entry.position}` : ""}
                  </span>
                  {entry.overrideCapacity ? (
                    <span className="ml-2 badge bg-slate-100 text-ink-500">override</span>
                  ) : null}
                </td>
                <td className="text-ink-500">{new Date(entry.bookedAt).toLocaleDateString()}</td>
                <td>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => removeMember(entry)}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            {data.roster.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-ink-500">
                  Nobody signed up yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
