import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { ClockWidget } from "@/components/ClockWidget";
import { dbConnect } from "@/lib/mongodb";
import { Signup } from "@/lib/models/Signup";
import { ClassSession } from "@/lib/models/ClassSession";
import { Types } from "mongoose";
import { env } from "@/lib/env";
import { formatClockTime } from "@/lib/time";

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

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">Hi {session.user.name?.split(" ")[0] ?? "there"}</h1>
        <p className="text-sm text-ink-500">
          Signed in as <strong>{role}</strong> · times shown in {env.gymTimezone.replace("_", " ")}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        {role === "staff" || role === "admin" ? <ClockWidget /> : null}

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
          Work here? Ask an admin to switch your account to <strong>staff</strong> and the time clock will appear on this
          page.
        </p>
      ) : null}
    </div>
  );
}
