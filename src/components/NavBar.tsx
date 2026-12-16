"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useState } from "react";
import { ROLE_LABEL } from "./ui";

type NavLink = {
  href: string;
  label: string;
  roles?: Array<"staff" | "admin" | "masters">;
};

const LINKS: NavLink[] = [
  { href: "/dashboard", label: "Home" },
  { href: "/teach", label: "Classes" },
  { href: "/timesheet", label: "My hours", roles: ["staff", "admin"] },
  { href: "/admin", label: "Admin", roles: ["admin"] },
];


export function NavBar() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const role = session?.user?.role;
  const roles = session?.user?.roles?.length ? session.user.roles : role ? [role] : [];
  // Every page is for signed-in people, so show no links until then.
  const visible = session?.user
    ? LINKS.filter((link) => !link.roles || link.roles.some((r) => roles.includes(r)))
    : [];

  return (
    <header className="sticky top-0 z-20 bg-navy-900 text-white shadow-sm print:hidden">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 font-black tracking-tight"
        >
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-500 text-sm text-white">
            DK
          </span>
          <span className="hidden text-sm sm:inline">DK FITNESS ARTS</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {visible.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                pathname === link.href || pathname.startsWith(`${link.href}/`)
                  ? "bg-white/15 text-white"
                  : "text-navy-100 hover:bg-white/10"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {status === "loading" ? null : session?.user ? (
            <>
              <span className="hidden text-xs text-navy-100 sm:inline">
                {session.user.name} · {roles.map((r) => ROLE_LABEL[r]).join(" + ")}
              </span>
              <button
                type="button"
                className="btn btn-on-dark"
                onClick={() => signOut({ callbackUrl: "/" })}
              >
                Sign out
              </button>
            </>
          ) : (
            <Link href="/login" className="btn btn-primary">
              Sign in
            </Link>
          )}
          {visible.length > 0 ? (
            <button
              type="button"
              aria-label="Toggle navigation"
              aria-expanded={open}
              className="btn btn-on-dark md:hidden"
              onClick={() => setOpen((value) => !value)}
            >
              ☰
            </button>
          ) : null}
        </div>
      </div>

      {open ? (
        <nav className="border-t border-white/10 bg-navy-900 px-4 py-2 md:hidden">
          {visible.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className={`block rounded-md px-3 py-2.5 text-sm font-semibold ${
                pathname === link.href || pathname.startsWith(`${link.href}/`)
                  ? "bg-white/15 text-white"
                  : "text-navy-100 hover:bg-white/10"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
