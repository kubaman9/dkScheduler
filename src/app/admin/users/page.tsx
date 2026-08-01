"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type AdminUser = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  role: "member" | "staff" | "admin";
  active: boolean;
  createdAt: string;
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (roleFilter) params.set("role", roleFilter);
      const data = await api<{ users: AdminUser[] }>(`/api/admin/users?${params.toString()}`);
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

  async function update(user: AdminUser, patch: Partial<Pick<AdminUser, "role" | "active">>) {
    setBusyId(user._id);
    try {
      await api(`/api/admin/users/${user._id}`, { method: "PATCH", json: patch });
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
        <h2 className="text-lg font-bold">Users</h2>
        <p className="text-sm text-ink-500">Grant staff/admin roles or deactivate an account.</p>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          className="input sm:flex-1"
          placeholder="Search name or email"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select className="select sm:w-48" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
          <option value="">All roles</option>
          <option value="member">Members</option>
          <option value="staff">Staff</option>
          <option value="admin">Admins</option>
        </select>
      </div>

      {error ? <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-700">{error}</p> : null}
      {loading ? <p className="text-sm text-ink-500">Loading…</p> : null}

      <div className="card table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user._id}>
                <td className="font-medium">{user.name}</td>
                <td className="text-ink-500">{user.email}</td>
                <td>
                  <select
                    className="select w-32"
                    value={user.role}
                    disabled={busyId === user._id}
                    onChange={(event) => update(user, { role: event.target.value as AdminUser["role"] })}
                  >
                    <option value="member">member</option>
                    <option value="staff">staff</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td>
                  <span
                    className={`badge ${user.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-ink-500"}`}
                  >
                    {user.active ? "active" : "deactivated"}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busyId === user._id}
                    onClick={() => update(user, { active: !user.active })}
                  >
                    {user.active ? "Deactivate" : "Reactivate"}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && users.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-ink-500">
                  No users match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
