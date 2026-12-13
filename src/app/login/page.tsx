"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";

const DEMO_MODE = ["1", "true", "yes", "on"].includes(
  (process.env.NEXT_PUBLIC_DEMO_MODE ?? "").toLowerCase(),
);
const DEMO_PASSWORD = "demo1234";
const DEMO_LOGINS = [
  {
    label: "Instructor",
    hint: "pick up classes, see your hours",
    email: "staff@demo.example",
  },
  {
    label: "Masters Club",
    hint: "assist classes each month",
    email: "masters@demo.example",
  },
  {
    label: "Admin",
    hint: "assign classes, add people, payroll",
    email: "admin@demo.example",
  },
];

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = params.get("callbackUrl") ?? "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signInWith(emailValue: string, passwordValue: string) {
    setBusy(true);
    setError("");

    const result = await signIn("credentials", {
      email: emailValue,
      password: passwordValue,
      redirect: false,
      callbackUrl,
    });
    setBusy(false);

    if (!result || result.error) {
      setError(
        "Email or password is incorrect, or the account is deactivated.",
      );
      return;
    }
    router.push(result.url ?? callbackUrl);
    router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await signInWith(email, password);
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <header>
        <h1 className="text-2xl font-black">Sign in</h1>
        <p className="text-sm text-ink-500">
          Instructors, Masters Club members and admins sign in here. An admin sets up your account.
        </p>
      </header>

      {DEMO_MODE ? (
        <section className="card space-y-3 p-5">
          <div>
            <h2 className="font-bold">Try the demo</h2>
            <p className="text-sm text-ink-500">
              Sample data only. Pick a role to sign in. Everything resets each
              morning.
            </p>
          </div>
          <div className="grid gap-2">
            {DEMO_LOGINS.map((demo) => (
              <button
                key={demo.email}
                type="button"
                className="btn btn-ghost w-full justify-between border border-slate-200 text-left"
                disabled={busy}
                onClick={() => signInWith(demo.email, DEMO_PASSWORD)}
              >
                <span className="font-semibold">{demo.label}</span>
                <span className="text-xs text-ink-500">{demo.hint}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <form className="card space-y-4 p-5" onSubmit={submit}>
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        {error ? (
          <p className="text-sm font-medium text-brand-600">{error}</p>
        ) : null}

        <button
          type="submit"
          className="btn btn-primary w-full"
          disabled={busy}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>

        <p className="text-sm text-ink-500">
          No account yet? Ask a DK admin to add you.
        </p>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-500">Loading…</p>}>
      <LoginForm />
    </Suspense>
  );
}
