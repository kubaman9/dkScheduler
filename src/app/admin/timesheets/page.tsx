import { TimesheetView } from "@/components/TimesheetView";

export const metadata = { title: "Timesheets — Admin" };

export default function AdminTimesheetsPage() {
  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-bold">Staff timesheets</h2>
        <p className="text-sm text-ink-500">
          Every punch in the selected pay period. Edits and deletes are recorded with your name, the original value and
          a reason.
        </p>
      </header>
      <TimesheetView admin />
    </div>
  );
}
