import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { TeachBoard } from "@/components/TeachBoard";

export const metadata = { title: "Classes — DK Fitness Arts" };

export default async function TeachPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/teach");

  const masters = session.user.role === "masters";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">{masters ? "Assist" : "Teach"}</h1>
        <p className="text-sm text-ink-500">
          {masters
            ? "Pick the classes you'll help out in. Masters Club members assist a set number of classes each month."
            : "Pick up the classes you'll teach. Your hours come from these classes, so there's nothing to clock."}
        </p>
      </header>
      <TeachBoard />
    </div>
  );
}
