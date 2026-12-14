import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { Providers } from "./providers";
import { NavBar } from "@/components/NavBar";

export const metadata: Metadata = {
  title: "DK Fitness Arts — Instructor Hours",
  description: "Instructor timesheets for DK Fitness Arts, kept by the classes each instructor teaches.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

const demoMode = ["1", "true", "yes", "on"].includes((process.env.NEXT_PUBLIC_DEMO_MODE ?? "").toLowerCase());

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>
          {demoMode ? (
            <div className="bg-brand-100 px-4 py-2 text-center text-xs font-medium text-brand-800 print:hidden">
              Live demo with sample data. <Link href="/login" className="underline">Sign in as a demo user</Link>
            </div>
          ) : null}
          <NavBar />
          <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-10">{children}</main>
          <footer className="print:hidden mx-auto w-full max-w-6xl px-4 pb-10 text-xs text-ink-500 sm:px-6">
            {demoMode
              ? "DK Fitness Arts demo · sample timetable and people, not real gym data."
              : "DK Fitness Arts · class times are synced from the gym\u2019s ZenPlanner calendar."}
          </footer>
        </Providers>
      </body>
    </html>
  );
}
