import { CoverageBoard } from "@/components/CoverageBoard";

export const dynamic = "force-dynamic";

const STATUSES = ["attention", "open", "cover", "drop", "check", "all"] as const;
type Status = (typeof STATUSES)[number];

export default async function AdminCoveragePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const initial: Status = STATUSES.includes(status as Status) ? (status as Status) : "attention";
  return <CoverageBoard initialStatus={initial} />;
}
