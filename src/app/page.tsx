import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  if (session?.user) redirect("/dashboard");

  return (
    <div className="space-y-8">
      <section className="card overflow-hidden">
        <div className="bg-navy-900 px-6 py-10 text-white sm:px-10">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-500">DK Fitness Arts · Staff</p>
          <h1 className="mt-3 text-3xl font-black leading-tight sm:text-4xl">Instructor hours, kept by the classes you teach.</h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-300">
            Pick up the classes you&apos;ll teach from your phone. Your hours add up from those classes, so there&apos;s
            nothing to clock in or out of.
          </p>
          <div className="mt-6">
            <Link href="/login" className="btn btn-primary">
              Sign in
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          {
            title: "Instructors",
            body: "See which classes need someone, take the ones you'll teach, drop one if plans change, and check your hours for the pay period.",
          },
          {
            title: "Masters Club",
            body: "Sign up to assist the classes you'll help out in and see how many you've done toward this month's requirement.",
          },
          {
            title: "Admins",
            body: "Assign instructors, add one-off classes, sync the week from DK's timetable, add accounts, track Masters Club assists, and run reports on hours for any dates.",
          },
        ].map((card) => (
          <div key={card.title} className="card p-5">
            <h2 className="font-bold">{card.title}</h2>
            <p className="mt-2 text-sm text-ink-700">{card.body}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
