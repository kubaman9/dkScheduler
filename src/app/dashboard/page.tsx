import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { dbConnect } from "@/lib/mongodb";
import { Signup } from "@/lib/models/Signup";
import { ClassSession } from "@/lib/models/ClassSession";
import { Types } from "mongoose";
import { env } from "@/lib/env";
import { formatClockTime } from "@/lib/time";
import { loadTeachingRows, resolvePeriod } from "@/lib/teaching";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/dashboard");

  const role = session.user.role;
  await dbConnect();

  const signups = await Signup.find({
    userId: new Types.ObjectId(session.user.id),
    status: { $in: ["booked", "waitlisted"] },
  })
    .limit(100)
    .lean();

  const upcoming = await ClassSession.find({
    _id: { $in: signups.map((signup) => signup.classId) },
    endsAt: { $gte: new Date() },
  })
    .sort({ startsAt: 1 })
    .limit(5)
    .lean();

  const statusByClass = new Map(signups.map((signup) => [String(signup.classId), signup.status]));

  // Instructors: hours this pay period come from the classes they teach.
  const isStaff = role === "staff" || role === "admin";
  let teachingCard: { taught: number; scheduled: number; label: string; next: typeof upcoming; open: number } | null = null;
  if (isStaff) {
    const now = new Date();
    const me = new Types.ObjectId(session.user.id);
    const period = resolvePeriod({ offset: 0 });
    const [rows, next, open] = await Promise.all([
      loadTeachingRows(period, [me], now),
      ClassSession.find({ teacherId: me, endsAt: { $gte: now }, cancelled: { $ne: true } })
        .sort({ startsAt: 1 })
        .limit(3)
        .lean(),
      ClassSession.countDocuments({
        teacherId: null,
        cancelled: { $ne: true },
        startsAt: { $gte: now, $lt: new Date(now.getTime() + 7 * 24 * 3600_000) },
      }),
    ]);
    teachingCard = {
      taught: rows[0]?.taughtHours ?? 0,
      scheduled: rows[0]?.scheduledHours ?? 0,
      label: period.label,
      next,
      open,
    };
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">Hi {session.user.name?.split(" ")[0] ?? "there"}</h1>
        <p className="text-sm text-ink-500">
          Signed in as <strong>{role}</strong> · times shown in {env.gymTimezone.replace("_", " ")}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        {teachingCard ? (
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Your teaching</h2>
              <Link href="/timesheet" className="text-sm font-semibold text-brand-600">
                Hours
              </Link>
            </div>
            <p className="mt-1 text-xs text-ink-500">Pay period {teachingCard.label}</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Taught</p>
                <p className="text-xl font-black">{teachingCard.taught.toFixed(2)} h</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-ink-500">Scheduled</p>
                <p className="text-xl font-black">{teachingCard.scheduled.toFixed(2)} h</p>
              </div>
            </div>
            {teachingCard.next.length > 0 ? (
              <ul className="mt-3 divide-y divide-slate-100">
                {teachingCard.next.map((item) => (
                  <li key={String(item._id)} className="py-2">
                    <p className="font-medium leading-tight">{item.name}</p>
                    <p className="text-sm text-ink-500">
                      {item.date} · {formatClockTime(item.startTime)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-500">You aren&apos;t teaching any upcoming classes yet.</p>
            )}
            <Link href="/teach" className="btn btn-primary mt-3 w-full justify-center">
              {teachingCard.open > 0
                ? `${teachingCard.open} class${teachingCard.open === 1 ? "" : "es"} need an instructor this week`
                : "Pick up classes"}
            </Link>
          </section>
        ) : null}

        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Your next classes</h2>
            <Link href="/my-classes" className="text-sm font-semibold text-brand-600">
              See all
            </Link>
          </div>

          {upcoming.length === 0 ? (
            <p className="mt-3 text-sm text-ink-500">
              Nothing booked yet.{" "}
              <Link href="/schedule" className="font-semibold text-brand-600">
                Browse the schedule
              </Link>
              .
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {upcoming.map((item) => (
                <li key={String(item._id)} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <p className="font-medium leading-tight">{item.name}</p>
                    <p className="text-sm text-ink-500">
                      {item.date} · {formatClockTime(item.startTime)}
                    </p>
                  </div>
                  <span
                    className={`badge ${
                      statusByClass.get(String(item._id)) === "booked"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {statusByClass.get(String(item._id))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {role === "member" ? (
        <p className="text-sm text-ink-500">
          Work here? Ask an admin to switch your account to <strong>staff</strong> so you can pick up classes to teach.
        </p>
      ) : null}
    </div>
  );
}
