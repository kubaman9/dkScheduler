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
            Book your mat time. Pick up classes to teach. All in one place.
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-300">
            The class schedule follows DK&apos;s own weekly timetable, so what you see here is what&apos;s on the floor.
            Members reserve spots, instructors sign up to teach, and their hours come straight from those classes.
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
            body: "Pick up the classes you'll teach from your phone. Your hours for the pay period add up from them.",
            href: "/teach",
            cta: "Pick up classes",
          },
          {
            title: "Admins",
            body: "Add custom classes, assign instructors, sync the week from DK's website, and export payroll hours.",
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
