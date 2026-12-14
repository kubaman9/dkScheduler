"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { api, errorMessage } from "@/lib/client";

type BootstrapStatus = { available: boolean; adminExists: boolean; tokenConfigured: boolean };

/**
 * First-run screen: creates the very first admin using ADMIN_BOOTSTRAP_TOKEN.
 * It disables itself as soon as an admin exists.
 */
export default function SetupPage() {
  const router = useRouter();
  const [status, setStatus] = useState<BootstrapStatus | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", token: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<BootstrapStatus>("/api/bootstrap-admin")
      .then(setStatus)
      .catch((caught) => setError(errorMessage(caught)));
  }, []);

  function update(field: keyof typeof form) {
    return (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/bootstrap-admin", { method: "POST", json: form });
      await signIn("credentials", { email: form.email, password: form.password, redirect: false });
      router.push("/admin");
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <header>
        <h1 className="text-2xl font-black">First-time setup</h1>
        <p className="text-sm text-ink-500">Create the gym&apos;s first admin account.</p>
      </header>

      {status && status.adminExists ? (
        <div className="card p-5 text-sm text-ink-700">
          An admin account already exists, so setup is closed. Ask that admin to grant your role.
        </div>
      ) : status && !status.tokenConfigured ? (
        <div className="card p-5 text-sm text-ink-700">
          Set <code className="rounded bg-slate-100 px-1">ADMIN_BOOTSTRAP_TOKEN</code> in your environment (and redeploy
          on Vercel) to enable this page. You can also run <code className="rounded bg-slate-100 px-1">npm run seed:admin</code>{" "}
          locally.
        </div>
      ) : (
        <form className="card space-y-4 p-5" onSubmit={submit}>
          <div>
            <label className="label" htmlFor="name">
              Full name
            </label>
            <input id="name" className="input" required value={form.name} onChange={update("name")} />
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input id="email" className="input" type="email" required value={form.email} onChange={update("email")} />
          </div>
          <div>
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="input"
              type="password"
              minLength={8}
              required
              value={form.password}
              onChange={update("password")}
            />
          </div>
          <div>
            <label className="label" htmlFor="token">
              Bootstrap token
            </label>
            <input id="token" className="input" required value={form.token} onChange={update("token")} />
            <p className="mt-1 text-xs text-ink-500">Must match ADMIN_BOOTSTRAP_TOKEN.</p>
          </div>

          {error ? <p className="text-sm font-medium text-brand-700">{error}</p> : null}

          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy ? "Creating…" : "Create admin"}
          </button>
        </form>
      )}
    </div>
  );
}
