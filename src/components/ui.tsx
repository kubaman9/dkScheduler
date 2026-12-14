import Link from "next/link";

export type Role = "staff" | "admin" | "masters";

export const ROLE_LABEL: Record<Role, string> = { staff: "Instructor", admin: "Admin", masters: "Masters Club" };

const ROLE_STYLE: Record<Role, string> = {
  staff: "bg-navy-100 text-navy-800",
  admin: "bg-brand-100 text-brand-800",
  masters: "bg-emerald-100 text-emerald-800",
};

/** Small label that says which kind of account is signed in. */
export function RolePill({ role }: { role: Role }) {
  return <span className={`badge ${ROLE_STYLE[role]}`}>{ROLE_LABEL[role]}</span>;
}

/** A figure with its label, for the top of a dashboard. */
export function Stat({
  label,
  value,
  hint,
  tone = "plain",
  href,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "plain" | "good" | "warn" | "onBlue";
  href?: string;
}) {
  const box =
    tone === "onBlue" ? "rounded-xl bg-white/10 p-3" : "rounded-xl border border-slate-200 bg-white p-3";
  const labelCls = tone === "onBlue" ? "text-navy-100" : "text-ink-500";
  const valueCls =
    tone === "onBlue"
      ? "text-white"
      : tone === "good"
        ? "text-emerald-700"
        : tone === "warn"
          ? "text-brand-700"
          : "text-ink-900";
  const body = (
    <>
      <p className={`text-xs font-semibold ${labelCls}`}>{label}</p>
      <p className={`mt-0.5 text-2xl font-black leading-tight ${valueCls}`}>{value}</p>
      {hint ? <p className={`text-xs ${labelCls}`}>{hint}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className={`${box} block hover:border-navy-200`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** One "do this next" row: orange when it needs attention, calm when all is well. */
export function ActionRow({
  href,
  title,
  detail,
  urgent = false,
}: {
  href: string;
  title: string;
  detail?: string;
  urgent?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition ${
        urgent ? "border-brand-200 bg-brand-50 hover:bg-brand-100" : "border-slate-200 bg-white hover:bg-slate-50"
      }`}
    >
      <span className="min-w-0">
        <span className={`block font-bold leading-tight ${urgent ? "text-brand-800" : "text-ink-900"}`}>{title}</span>
        {detail ? <span className="mt-0.5 block text-sm text-ink-500">{detail}</span> : null}
      </span>
      <span aria-hidden className={`text-lg ${urgent ? "text-brand-700" : "text-ink-500"}`}>
        ›
      </span>
    </Link>
  );
}

/** Big square shortcut used in the admin's quick links grid. */
export function Shortcut({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <Link href={href} className="card block p-3.5 hover:border-navy-200 hover:bg-navy-50">
      <span className="block font-bold text-navy-800">{title}</span>
      <span className="mt-0.5 block text-xs text-ink-500">{detail}</span>
    </Link>
  );
}
