import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Types } from "mongoose";
import { authOptions } from "@/lib/auth";
import { dbConnect } from "@/lib/mongodb";
import { ClassSession } from "@/lib/models/ClassSession";
import { formatClockTime } from "@/lib/time";
import { loadTeachingRows, resolvePeriod } from "@/lib/teaching";
import { getMastersRequirement, loadMastersProgress, monthRange } from "@/lib/masters";
import { ActionRow, RolePill, Shortcut, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

/** "2026-12-14" -> "Mon, Dec 14" */
function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

function hours(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)} h`;
}

function plural(count: number, word: string, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

type UpcomingItem = { id: string; name: string; date: string; startTime: string };

function UpcomingList({ title, items, empty }: { title: string; items: UpcomingItem[]; empty: string }) {
  return (
    <section className="card p-4">
      <h2 className="font-bold">{title}</h2>
      {items.length > 0 ? (
        <ul className="mt-2 divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 font-medium leading-tight">{item.name}</span>
              <span className="shrink-0 text-right text-sm text-ink-500">
                {shortDate(item.date)}
                <br />
                {formatClockTime(item.startTime)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-500">{empty}</p>
      )}
    </section>
  );
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/dashboard");

  const firstName = session.user.name?.split(" ")[0] ?? "there";
  await dbConnect();
  if (session.user.role === "masters") {
    return <MastersHome userId={session.user.id} firstName={firstName} />;
  }
  const isAdmin = session.user.role === "admin";

  // Hours this pay period come from the classes each person teaches.
  const now = new Date();
  const me = new Types.ObjectId(session.user.id);
  const period = resolvePeriod({ offset: 0 });
  const weekAhead = new Date(now.getTime() + 7 * 24 * 3600_000);
  const month = monthRange(now);

  const [rows, next, open, teamRows, required] = await Promise.all([
    loadTeachingRows(period, [me], now),
    ClassSession.find({ teacherId: me, endsAt: { $gte: now }, cancelled: { $ne: true } })
      .sort({ startsAt: 1 })
      .limit(4)
      .lean(),
    ClassSession.countDocuments({
      teacherId: null,
      cancelled: { $ne: true },
      startsAt: { $gte: now, $lt: weekAhead },
    }),
    isAdmin ? loadTeachingRows(period, "all", now) : Promise.resolve([]),
    isAdmin ? getMastersRequirement() : Promise.resolve(0),
  ]);

  const taught = rows[0]?.taughtHours ?? 0;
  const scheduled = rows[0]?.scheduledHours ?? 0;
  const upcoming: UpcomingItem[] = next.map((item) => ({
    id: String(item._id),
    name: item.name,
    date: item.date,
    startTime: item.startTime,
  }));

  if (!isAdmin) {
    const first = upcoming[0];
    return (
      <div className="space-y-4">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-black">Hi {firstName}</h1>
          <RolePill role="staff" />
        </header>

        <section className="rounded-2xl bg-navy-900 p-4 text-white">
          <p className="text-sm text-navy-100">Your hours · pay period {period.label}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Stat tone="onBlue" label="Taught" value={hours(taught)} />
            <Stat tone="onBlue" label="Still scheduled" value={hours(scheduled)} />
          </div>
          <p className="mt-3 text-sm text-navy-100">
            {first
              ? `Next up: ${first.name}, ${shortDate(first.date)} at ${formatClockTime(first.startTime)}`
              : "You aren't teaching any upcoming classes yet."}
          </p>
        </section>

        <ActionRow
          href="/teach"
          urgent={open > 0}
          title={open > 0 ? `${plural(open, "class", "classes")} need an instructor` : "Pick up classes"}
          detail={open > 0 ? "In the next 7 days. Tap to pick one up." : "Every class this week has an instructor."}
        />

        <UpcomingList title="Your next classes" items={upcoming} empty="Nothing scheduled for you yet." />

        <Link href="/timesheet" className="btn btn-blue w-full justify-center">
          See your full timesheet
        </Link>
      </div>
    );
  }

  const mastersRows = await loadMastersProgress(month, required, "all", now);
  const mastersMet = mastersRows.filter((m) => m.met).length;
  const mastersShort = mastersRows.filter((m) => !m.onTrack).length;
  const teamTaught = teamRows.reduce((sum, row) => sum + row.taughtHours, 0);
  const teamScheduled = teamRows.reduce((sum, row) => sum + row.scheduledHours, 0);
  const allSet = open === 0 && mastersShort === 0;

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black">Hi {firstName}</h1>
        <RolePill role="admin" />
      </header>

      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wide text-ink-500">Needs your attention</h2>
        {allSet ? (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm font-semibold text-emerald-800">
            All set. Every class this week has an instructor, and Masters Club is on track.
          </p>
        ) : (
          <>
            {open > 0 ? (
              <ActionRow
                urgent
                href="/admin/classes"
                title={`Assign ${plural(open, "open class", "open classes")}`}
                detail="No instructor yet, in the next 7 days."
              />
            ) : null}
            {mastersShort > 0 ? (
              <ActionRow
                urgent
                href="/admin/masters"
                title={`${plural(mastersShort, "Masters member")} short this month`}
                detail={`Each needs ${plural(required, "assist")} in ${month.label}.`}
              />
            ) : null}
          </>
        )}
      </section>

      <section className="rounded-2xl bg-navy-900 p-4 text-white">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-bold">Team this pay period</p>
          <p className="text-xs text-navy-100">{period.label}</p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Stat tone="onBlue" label="Hours taught" value={hours(teamTaught)} />
          <Stat tone="onBlue" label="Still scheduled" value={hours(teamScheduled)} />
          <Stat tone="onBlue" label="Instructors teaching" value={teamRows.length} />
          <Stat
            tone="onBlue"
            label="Masters done"
            value={`${mastersMet} of ${mastersRows.length}`}
            hint={month.label}
          />
        </div>
        <Link href="/admin/reports" className="btn btn-primary mt-3 w-full justify-center">
          Run a report
        </Link>
      </section>

      <section>
        <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Shortcuts</h2>
        <div className="grid grid-cols-2 gap-2">
          <Shortcut href="/admin/classes" title="Assign classes" detail="Who teaches what" />
          <Shortcut href="/admin/reports" title="Reports" detail="Hours, classes, Masters" />
          <Shortcut href="/admin/timesheets" title="Payroll hours" detail="Each instructor's lines" />
          <Shortcut href="/admin/masters" title="Masters Club" detail="Monthly assists" />
          <Shortcut href="/admin/users" title="People" detail="Add or edit accounts" />
          <Shortcut href="/admin/sync" title="Sync timetable" detail="From the DK website" />
        </div>
      </section>

      <section className="card p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-bold">Your own teaching</h2>
          <Link href="/timesheet" className="text-sm font-semibold text-brand-700">
            Timesheet
          </Link>
        </div>
        <p className="mt-1 text-sm text-ink-500">
          {hours(taught)} taught, {hours(scheduled)} still scheduled.
          {upcoming[0]
            ? ` Next: ${upcoming[0].name}, ${shortDate(upcoming[0].date)} at ${formatClockTime(upcoming[0].startTime)}.`
            : ""}
        </p>
      </section>
    </div>
  );
}

async function MastersHome({ userId, firstName }: { userId: string; firstName: string }) {
  const now = new Date();
  const month = monthRange(now);
  const required = await getMastersRequirement();
  const [progress] = await loadMastersProgress(month, required, [new Types.ObjectId(userId)], now);
  const done = progress?.done ?? 0;
  const upcomingCount = progress?.upcoming ?? 0;
  const left = Math.max(0, required - done - upcomingCount);
  const pct = required > 0 ? Math.min(100, Math.round((done / required) * 100)) : 100;
  const next: UpcomingItem[] = (progress?.lines ?? [])
    .filter((line) => !line.done)
    .slice(0, 4)
    .map((line) => ({ id: line.id, name: line.name, date: line.date, startTime: line.startTime }));

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black">Hi {firstName}</h1>
        <RolePill role="masters" />
      </header>

      <section className="rounded-2xl bg-navy-900 p-4 text-white">
        <p className="text-sm text-navy-100">Your assists · {month.label}</p>
        <p className="mt-1 text-4xl font-black">
          {done} <span className="text-base font-semibold text-navy-100">of {required} done</span>
        </p>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-3 text-sm text-navy-100">
          {upcomingCount > 0 ? `${upcomingCount} more signed up. ` : ""}
          {done >= required
            ? "You've met this month's requirement."
            : left > 0
              ? `Pick ${plural(left, "more class", "more classes")} before the month ends.`
              : "You're signed up for enough classes this month."}
        </p>
      </section>

      <ActionRow
        href="/teach"
        urgent={left > 0}
        title={left > 0 ? "Pick classes to assist" : "See classes you can assist"}
        detail={left > 0 ? `${plural(left, "more", "more")} needed in ${month.label}.` : "Extra assists are always welcome."}
      />

      <UpcomingList title="Coming up" items={next} empty="You haven't signed up to assist any classes yet." />
    </div>
  );
}
