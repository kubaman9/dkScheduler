"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/coverage", label: "Coverage" },
  { href: "/admin/classes", label: "Classes" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/timesheets", label: "Hours" },
  { href: "/admin/masters", label: "Masters & rules" },
  { href: "/admin/users", label: "People" },
  { href: "/admin/history", label: "History" },
  { href: "/admin/sync", label: "Sync" },
];

/** Admin section tabs: one scrollable row on a phone, current tab in blue. */
export function AdminTabs() {
  const pathname = usePathname();
  return (
    <nav className="-mx-4 mt-3 flex gap-1 overflow-x-auto no-scrollbar border-b border-slate-200 px-4 pb-2 print:hidden sm:mx-0 sm:px-0">
      {TABS.map((tab) => {
        const active = tab.href === "/admin" ? pathname === "/admin" : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
              active ? "bg-navy-800 text-white" : "text-ink-700 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
