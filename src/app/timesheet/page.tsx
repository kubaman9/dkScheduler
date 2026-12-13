import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { TimesheetView } from "@/components/TimesheetView";

export const metadata = { title: "My hours — DK Fitness Arts" };

export default async function TimesheetPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/timesheet");
  if (session.user.role === "member") redirect("/dashboard");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">My hours</h1>
        <p className="text-sm text-ink-500">
          Built from the classes you teach.{" "}
          <Link href="/teach" className="font-semibold text-brand-600">
            Pick up more classes
          </Link>
          .
        </p>
      </header>
      <TimesheetView />
    </div>
  );
}
