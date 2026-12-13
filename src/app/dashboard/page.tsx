import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Types } from "mongoose";
import { authOptions } from "@/lib/auth";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { env } from "@/lib/env";
import { formatClockTime } from "@/lib/time";
import { loadTeachingRows, resolvePeriod } from "@/lib/teaching";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/dashboard");

  const isAdmin = session.user.role === "admin";
  await dbConnect();

  // Hours this pay period come from the classes each person teaches.
  const now = new Date();
  const me = new Types.ObjectId(session.user.id);
  const period = resolvePeriod({ offset: 0 });
  const weekAhead = new Date(now.getTime() + 7 * 24 * 3600_000);

  const [rows, next, open, teamRows] = await Promise.all([
    loadTeachingRows(period, [me], now),
    ClassSession.find({
      teacherId: me,
      endsAt: { $gte: now },
      cancelled: { $ne: true },
    })
      .sort({ startsAt: 1 })
      .limit(3)
      .lean(),
    ClassSession.countDocuments({
      teacherId: null,
      cancelled: { $ne: true },
      startsAt: { $gte: now, $lt: weekAhead },
    }),
    isAdmin ? loadTeachingRows(period, "all", now) : Promise.resolve([]),
  ]);

  const taught = rows[0]?.taughtHours ?? 0;
  const scheduled = rows[0]?.scheduledHours ?? 0;
  const teamTaught = teamRows.reduce((sum, row) => sum + row.taughtHours, 0);
  const teamScheduled = teamRows.reduce(
    (sum, row) => sum + row.scheduledHours,
    0,
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">
          Hi {session.user.name?.split(" ")[0] ?? "there"}
        </h1>
        <p className="text-sm text-ink-500">
          {isAdmin ? "Admin" : "Instructor"} · pay period {period.label} · times
          in {env.gymTimezone.replace("_", " ")}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        {isAdmin ? (
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Team hours</h2>
              <Link
                href="/admin/timesheets"
                className="text-sm font-semibold text-brand-600"
              >
                Payroll
              </Link>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Taught so far</p>
                <p className="text-xl font-black">{teamTaught.toFixed(2)} h</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Still scheduled</p>
                <p className="text-xl font-black">
                  {teamScheduled.toFixed(2)} h
                </p>
              </div>
            </div>
            <p className="mt-3 text-sm text-ink-500">
              {teamRows.length} instructor{teamRows.length === 1 ? "" : "s"}{" "}
              teaching this pay period.
            </p>
            <Link
              href="/admin/classes"
              className="btn btn-primary mt-3 w-full justify-center"
            >
              {open > 0
                ? `Assign ${open} open class${open === 1 ? "" : "es"} this week`
                : "Manage classes"}
            </Link>
          </section>
        ) : null}

        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Your hours</h2>
            <Link
              href="/timesheet"
              className="text-sm font-semibold text-brand-600"
            >
              Details
            </Link>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-ink-500">Taught</p>
              <p className="text-xl font-black">{taught.toFixed(2)} h</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-ink-500">Scheduled</p>
              <p className="text-xl font-black">{scheduled.toFixed(2)} h</p>
            </div>
          </div>
          {next.length > 0 ? (
            <>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">
                Your next classes
              </p>
              <ul className="mt-1 divide-y divide-slate-100">
                {next.map((item) => (
                  <li key={String(item._id)} className="py-2">
                    <p className="font-medium leading-tight">{item.name}</p>
                    <p className="text-sm text-ink-500">
                      {item.date} · {formatClockTime(item.startTime)}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-500">
              You aren&apos;t teaching any upcoming classes yet.
            </p>
          )}
          <Link
            href="/teach"
            className={`btn mt-3 w-full justify-center ${isAdmin ? "btn-ghost border border-slate-200" : "btn-primary"}`}
          >
            {!isAdmin && open > 0
              ? `${open} class${open === 1 ? "" : "es"} need an instructor this week`
              : "Pick up classes"}
          </Link>
        </section>
      </div>
    </div>
  );
}
