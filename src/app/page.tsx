import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  if (session?.user) redirect("/dashboard");

  return (
    <div className="space-y-10">
      <section className="card overflow-hidden">
        <div className="bg-ink-900 px-6 py-10 text-white sm:px-10">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-500">DK Fitness Arts</p>
          <h1 className="mt-3 text-3xl font-black leading-tight sm:text-4xl">
            Book your mat time. Clock your shift. All in one place.
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-300">
            The class schedule mirrors the gym&apos;s ZenPlanner calendar, so what you see here is what&apos;s on the
            floor. Members reserve spots, staff punch in and out, and admins keep rosters and hours straight.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/schedule" className="btn btn-primary">
              View the schedule
            </Link>
            <Link href="/signup" className="btn btn-ghost">
              Create an account
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          {
            title: "Members",
            body: "Browse upcoming classes, reserve a spot, join a waitlist when a class is full, and cancel in a tap.",
            href: "/schedule",
            cta: "Browse classes",
          },
          {
            title: "Staff",
            body: "Clock in from your phone on the gym floor and check your hours for the current pay period.",
            href: "/dashboard",
            cta: "Go to the clock",
          },
          {
            title: "Admins",
            body: "Set capacities, manage rosters and roles, edit punches with a full audit trail, and watch the sync.",
            href: "/admin",
            cta: "Open admin",
          },
        ].map((card) => (
          <div key={card.title} className="card flex flex-col gap-3 p-5">
            <h2 className="font-bold">{card.title}</h2>
            <p className="text-sm text-ink-700">{card.body}</p>
            <Link href={card.href} className="mt-auto text-sm font-semibold text-brand-600">
              {card.cta} →
            </Link>
          </div>
        ))}
      </section>
    </div>
  );
}
