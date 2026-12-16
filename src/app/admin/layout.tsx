import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { AdminTabs } from "@/components/AdminTabs";
import { RolePill } from "@/components/ui";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login?callbackUrl=/admin");
  if (!(session.user.roles ?? [session.user.role]).includes("admin")) redirect("/dashboard");

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-black">Admin</h1>
          <RolePill role="admin" />
        </div>
        <AdminTabs />
      </div>
      {children}
    </div>
  );
}
