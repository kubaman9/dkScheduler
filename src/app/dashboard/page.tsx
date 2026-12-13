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
import { getMastersRequirement, loadMastersProgress, monthRange } from "@/lib/masters";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/dashboard");

  const isAdmin = session.user.role === "admin";
  await dbConnect();
  if (session.user.role === "masters") {
    return <MastersHome userId={session.user.id} firstName={session.user.name?.split(" ")[0] ?? "there"} />;
  }

  // Hours this pay period come from the classes each person teaches.
  const now = new Date();
  const me = new Types.ObjectId(session.user.id);
  const period = resolvePeriod({ offset: 0 });
  const weekAhead = new Date(now.getTime() + 7 * 24 * 3600_000);

  const month = monthRange(now);
  const [rows, next, open, teamRows, required] = await Promise.all([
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
    getMastersRequirement(),
  ]);
  const mastersRows = isAdmin ? await loadMastersProgress(month, required, "all", now) : [];
  const mastersMet = mastersRows.filter((m) => m.met).length;
  const mastersBehind = mastersRows.filter((m) => !m.onTrack).length;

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

        {isAdmin ? (
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Masters Club</h2>
              <Link href="/admin/masters" className="text-sm font-semibold text-brand-600">
                Details
              </Link>
            </div>
            <p className="mt-1 text-sm text-ink-500">
              {month.label} · {required} assist{required === 1 ? "" : "s"} each
            </p>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Members</p>
                <p className="text-xl font-black">{mastersRows.length}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Done</p>
                <p className="text-xl font-black text-emerald-700">{mastersMet}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Short</p>
                <p className={`text-xl font-black ${mastersBehind ? "text-amber-700" : ""}`}>{mastersBehind}</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-ink-500">
              {mastersBehind > 0
                ? `${mastersBehind} member${mastersBehind === 1 ? " hasn't" : "s haven't"} signed up for enough classes yet.`
                : "Everyone has met or signed up for this month's assists."}
            </p>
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

async function MastersHome({ userId, firstName }: { userId: string; firstName: string }) {
  const now = new Date();
  const month = monthRange(now);
  const required = await getMastersRequirement();
  const [progress] = await loadMastersProgress(month, required, [new Types.ObjectId(userId)], now);
  const done = progress?.done ?? 0;
  const upcoming = progress?.upcoming ?? 0;
  const left = Math.max(0, required - done - upcoming);
  const pct = required > 0 ? Math.min(100, Math.round((done / required) * 100)) : 100;
  const next = (progress?.lines ?? []).filter((line) => !line.done).slice(0, 3);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">Hi {firstName}</h1>
        <p className="text-sm text-ink-500">Masters Club · {month.label}</p>
      </header>
      <section className="card p-5">
        <h2 className="text-lg font-bold">Your assists this month</h2>
        <p className="mt-2 text-3xl font-black">
          {done} <span className="text-base font-semibold text-ink-500">of {required} done</span>
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-3 text-sm text-ink-500">
          {upcoming > 0 ? `${upcoming} more signed up. ` : ""}
          {left > 0
            ? `Pick ${left} more class${left === 1 ? "" : "es"} to assist before the month ends.`
            : done >= required
              ? "You've met this month's requirement."
              : "You're signed up for enough classes this month."}
        </p>
        {next.length > 0 ? (
          <>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">Coming up</p>
            <ul className="mt-1 divide-y divide-slate-100">
              {next.map((line) => (
                <li key={line.id} className="py-2">
                  <p className="font-medium leading-tight">{line.name}</p>
                  <p className="text-sm text-ink-500">
                    {line.date} · {formatClockTime(line.startTime)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <Link href="/teach" className="btn btn-primary mt-4 w-full justify-center">
          Pick classes to assist
        </Link>
      </section>
    </div>
  );
}
