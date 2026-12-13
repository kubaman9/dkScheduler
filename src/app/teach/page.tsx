import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { TeachBoard } from "@/components/TeachBoard";

export const metadata = { title: "Teach — DK Fitness Arts" };

export default async function TeachPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/teach");
  if (session.user.role === "member") redirect("/dashboard");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">Teach</h1>
        <p className="text-sm text-ink-500">
          Pick up the classes you&apos;ll teach. Your hours come from these classes, so there&apos;s nothing to clock.
        </p>
      </header>
      <TeachBoard />
    </div>
  );
}
