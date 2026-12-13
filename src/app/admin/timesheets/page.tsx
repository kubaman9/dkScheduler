import { TimesheetView } from "@/components/TimesheetView";

export const metadata = { title: "Instructor hours — Admin" };

export default function AdminTimesheetsPage() {
  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-bold">Instructor hours</h2>
        <p className="text-sm text-ink-500">
          Hours for payroll, built from the classes each instructor is signed up to teach. Change who teaches a class on
          the Teach page; the hours follow.
        </p>
      </header>
      <TimesheetView admin />
    </div>
  );
}
