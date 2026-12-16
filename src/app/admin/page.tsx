import Link from "next/link";
import { dbConnect } from "@/lib/mongodb";
import { User } from "@/lib/models/User";
import { ClassSession } from "@/lib/models/ClassSession";
import { SyncLog } from "@/lib/models/SyncLog";
import { env } from "@/lib/env";
import { formatDateTime } from "@/lib/time";
import { withRole } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  await dbConnect();
  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * 86_400_000);

  const [staff, admins, upcomingClasses, lastSync, needInstructor] = await Promise.all([
    User.countDocuments({ active: true, ...withRole("staff") }),
    User.countDocuments({ active: true, ...withRole("admin") }),
    ClassSession.countDocuments({ startsAt: { $gte: now, $lt: weekAhead }, cancelled: false }),
    SyncLog.findOne().sort({ ranAt: -1 }).lean(),
    ClassSession.countDocuments({ startsAt: { $gte: now, $lt: weekAhead }, cancelled: false, teacherId: null }),
  ]);

  const stats = [
    { label: "Need an instructor (7 days)", value: needInstructor, href: "/admin/coverage?status=open" },
    { label: "Classes next 7 days", value: upcomingClasses, href: "/admin/classes" },
    { label: "Instructors", value: staff, href: "/admin/users" },
    { label: "Admins", value: admins, href: "/admin/users" },
  ];

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((stat) => {
          const body = (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{stat.label}</p>
              <p className="mt-1 text-2xl font-black">{stat.value}</p>
            </>
          );
          return "href" in stat && stat.href ? (
            <Link key={stat.label} href={stat.href} className="card block p-4 hover:bg-slate-50">
              {body}
            </Link>
          ) : (
            <div key={stat.label} className="card p-4">
              {body}
            </div>
          );
        })}
      </section>

      <Link
        href="/admin/reports"
        className="flex items-center justify-between gap-3 rounded-2xl bg-navy-900 p-4 text-white hover:bg-navy-800"
      >
        <span>
          <span className="block font-bold">Reports</span>
          <span className="block text-sm text-navy-100">
            Hours per instructor, class coverage and Masters Club assists for any dates. Download as CSV or print.
          </span>
        </span>
        <span aria-hidden className="text-2xl text-brand-500">
          ›
        </span>
      </Link>

      <section className="card p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Schedule sync</h2>
          <Link href="/admin/sync" className="text-sm font-semibold text-brand-700">
            Manage
          </Link>
        </div>
        {lastSync ? (
          <p className="mt-2 text-sm text-ink-700">
            Last run {formatDateTime(lastSync.ranAt, env.gymTimezone)} · <strong>{lastSync.status}</strong> ·{" "}
            {lastSync.classesFound} classes found ({lastSync.classesCreated} new, {lastSync.classesUpdated} updated)
            {lastSync.error ? ` · ${lastSync.error}` : ""}
          </p>
        ) : (
          <p className="mt-2 text-sm text-ink-500">
            No sync has run yet. Trigger one from the Sync tab, or wait for the daily automatic sync.
          </p>
        )}
      </section>
    </div>
  );
}
