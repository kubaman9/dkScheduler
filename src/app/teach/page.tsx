import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { canAssist, canTeach } from "@/lib/roles";
import { TeachBoard } from "@/components/TeachBoard";
import Link from "next/link";

export const metadata = { title: "Classes — DK Fitness Arts" };

type Props = { searchParams: Promise<{ mode?: string }> };

export default async function TeachPage({ searchParams }: Props) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/teach");

  const roles = session.user.roles?.length ? session.user.roles : [session.user.role];
  const teaches = canTeach(roles);
  const assists = canAssist(roles);
  const { mode: asked } = await searchParams;
  const mode = teaches && assists ? (asked === "assist" ? "assist" : "teach") : assists ? "assist" : "teach";

  return (
    <div className="space-y-5">
      <header className="space-y-3">
        <div>
          <h1 className="text-2xl font-black">{mode === "assist" ? "Assist" : "Teach"}</h1>
          <p className="text-sm text-ink-500">
            {mode === "assist"
              ? "Pick the classes you'll help out in. Masters Club members assist a set number of classes each month."
              : "Pick up the classes you'll teach. Your hours come from these classes, so there's nothing to clock."}
          </p>
        </div>
        {teaches && assists ? (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-bold">
            <Link
              href="/teach"
              className={`rounded-lg px-3 py-2 text-center ${mode === "teach" ? "bg-white text-navy-800 shadow-sm" : "text-ink-500"}`}
            >
              Teaching
            </Link>
            <Link
              href="/teach?mode=assist"
              className={`rounded-lg px-3 py-2 text-center ${mode === "assist" ? "bg-white text-navy-800 shadow-sm" : "text-ink-500"}`}
            >
              Masters Club assists
            </Link>
          </div>
        ) : null}
      </header>
      <TeachBoard mode={mode} />
    </div>
  );
}
