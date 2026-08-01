import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { TimesheetView } from "@/components/TimesheetView";
import { ClockWidget } from "@/components/ClockWidget";

export const metadata = { title: "My timesheet — DK Fitness Arts" };

export default async function TimesheetPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/timesheet");
  if (session.user.role === "member") redirect("/dashboard");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">My timesheet</h1>
        <p className="text-sm text-ink-500">Your shifts and hours for each pay period.</p>
      </header>
      <ClockWidget />
      <TimesheetView />
    </div>
  );
}
