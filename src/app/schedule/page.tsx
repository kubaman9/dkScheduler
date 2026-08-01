import { ClassBrowser } from "@/components/ClassBrowser";

export const metadata = { title: "Class schedule — DK Fitness Arts" };

export default function SchedulePage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-black">Class schedule</h1>
        <p className="text-sm text-ink-500">Synced from the gym&apos;s ZenPlanner calendar.</p>
      </header>
      <ClassBrowser />
    </div>
  );
}
