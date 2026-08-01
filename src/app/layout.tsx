import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";
import { NavBar } from "@/components/NavBar";

export const metadata: Metadata = {
  title: "DK Fitness Arts — Schedule & Staff Portal",
  description: "Book classes, manage rosters, and track staff hours for DK Fitness Arts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>
          <NavBar />
          <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-10">{children}</main>
          <footer className="mx-auto w-full max-w-6xl px-4 pb-10 text-xs text-ink-500 sm:px-6">
            DK Fitness Arts · class times are synced from the gym&apos;s ZenPlanner calendar.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
