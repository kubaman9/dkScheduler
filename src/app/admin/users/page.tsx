"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type Role = "staff" | "admin" | "masters";

type AdminUser = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  roles: Role[];
  active: boolean;
  createdAt: string;
};

const ROLE_CHOICES: Array<{ value: Role; label: string }> = [
  { value: "staff", label: "Instructor" },
  { value: "masters", label: "Masters Club" },
  { value: "admin", label: "Admin" },
];

const EMPTY_FORM = {
  name: "",
  email: "",
  phone: "",
  password: "",
  role: "staff" as Role,
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (roleFilter) params.set("role", roleFilter);
      const data = await api<{ users: AdminUser[] }>(
        `/api/admin/users?${params.toString()}`,
      );
      setUsers(data.users);
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter]);

  useEffect(() => {
    const timer = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  function toggleRole(user: AdminUser, role: Role) {
    const current = user.roles?.length ? user.roles : [user.role];
    const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
    if (next.length === 0) {
      setError(`${user.name} needs at least one role. Turn the account off instead.`);
      return;
    }
    const main = next.includes(user.role)
      ? user.role
      : (["admin", "staff", "masters"] as Role[]).find((r) => next.includes(r))!;
    void update(user, { role: main, roles: next });
  }

  async function update(
    user: AdminUser,
    patch: Partial<Pick<AdminUser, "role" | "roles" | "active">>,
  ) {
    setBusyId(user._id);
    setNotice("");
    try {
      await api(`/api/admin/users/${user._id}`, {
        method: "PATCH",
        json: patch,
      });
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      await api("/api/admin/users", { method: "POST", json: form });
      setNotice(
        `Added ${form.name} as ${form.role === "admin" ? "an admin" : form.role === "staff" ? "an instructor" : "a Masters Club member"}. Share their email and starting password with them.`,
      );
      setForm(EMPTY_FORM);
      setShowForm(false);
      await load();
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">People</h2>
          <p className="text-sm text-ink-500">
            Add instructors and Masters Club members, make someone an admin, or turn off an account.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary shrink-0"
          onClick={() => setShowForm((value) => !value)}
        >
          {showForm ? "Close" : "Add"}
        </button>
      </header>

      {showForm ? (
        <form className="card grid gap-3 p-4 sm:grid-cols-2" onSubmit={create}>
          <div>
            <label className="label" htmlFor="new-name">
              Name
            </label>
            <input
              id="new-name"
              className="input"
              required
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="new-email">
              Email
            </label>
            <input
              id="new-email"
              className="input"
              type="email"
              required
              value={form.email}
              onChange={(event) =>
                setForm({ ...form, email: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="new-phone">
              Phone (optional)
            </label>
            <input
              id="new-phone"
              className="input"
              type="tel"
              value={form.phone}
              onChange={(event) =>
                setForm({ ...form, phone: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="new-password">
              Starting password
            </label>
            <input
              id="new-password"
              className="input"
              type="text"
              autoComplete="off"
              minLength={8}
              required
              value={form.password}
              onChange={(event) =>
                setForm({ ...form, password: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="new-role">
              Role (add more roles from their card after)
            </label>
            <select
              id="new-role"
              className="select"
              value={form.role}
              onChange={(event) =>
                setForm({ ...form, role: event.target.value as Role })
              }
            >
              <option value="staff">Instructor</option>
              <option value="masters">Masters Club</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="btn btn-primary w-full"
              disabled={saving}
            >
              {saving ? "Adding…" : "Add account"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          className="input sm:flex-1"
          placeholder="Search name or email"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          className="select sm:w-48"
          value={roleFilter}
          onChange={(event) => setRoleFilter(event.target.value)}
        >
          <option value="">Everyone</option>
          <option value="staff">Instructors</option>
          <option value="masters">Masters Club</option>
          <option value="admin">Admins</option>
        </select>
      </div>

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

      <ul className="space-y-2">
        {users.map((user) => (
          <li
            key={user._id}
            className={`card p-4 ${user.active ? "" : "opacity-60"}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold leading-tight">{user.name}</p>
                <p className="truncate text-sm text-ink-500">{user.email}</p>
                {user.phone ? (
                  <p className="text-sm text-ink-500">{user.phone}</p>
                ) : null}
              </div>
              {!user.active ? (
                <span className="badge shrink-0 bg-slate-100 text-ink-500">
                  turned off
                </span>
              ) : null}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <div className="flex flex-1 flex-wrap gap-1.5" role="group" aria-label={`Roles for ${user.name}`}>
                {ROLE_CHOICES.map((choice) => {
                  const on = (user.roles?.length ? user.roles : [user.role]).includes(choice.value);
                  return (
                    <button
                      key={choice.value}
                      type="button"
                      aria-pressed={on}
                      disabled={busyId === user._id}
                      onClick={() => toggleRole(user, choice.value)}
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                        on ? "bg-navy-800 text-white" : "bg-slate-100 text-ink-500"
                      }`}
                    >
                      {on ? "✓ " : ""}
                      {choice.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="btn btn-ghost border border-slate-200"
                disabled={busyId === user._id}
                onClick={() => update(user, { active: !user.active })}
              >
                {user.active ? "Turn off" : "Turn on"}
              </button>
            </div>
          </li>
        ))}
        {!loading && users.length === 0 ? (
          <li className="text-sm text-ink-500">No one matches.</li>
        ) : null}
      </ul>
    </div>
  );
}
