"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type Status = {
  openShift: boolean;
  since: string | null;
  lastPunch: { type: "in" | "out"; timestamp: string } | null;
  period: { label: string };
  periodHours: number;
  timezone: string;
};

/**
 * The clock in/out control staff use from the gym floor. Big touch targets,
 * a live elapsed timer, and an optional (never required) location capture —
 * the API is the thing that actually enforces "no double clock-in".
 */
export function ClockWidget() {
  const [status, setStatus] = useState<Status | null>(null);
  const [elapsed, setElapsed] = useState("00:00:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [location, setLocation] = useState("");
  const [shareLocation, setShareLocation] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await api<Status>("/api/punches/status"));
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!status?.openShift || !status.since) {
      setElapsed("00:00:00");
      return;
    }
    const started = new Date(status.since).getTime();
    const tick = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
      const hh = String(Math.floor(seconds / 3600)).padStart(2, "0");
      const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
      const ss = String(seconds % 60).padStart(2, "0");
      setElapsed(`${hh}:${mm}:${ss}`);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [status]);

  async function punch(type: "in" | "out") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const coordinates = shareLocation ? await readPosition() : undefined;
      await api("/api/punches", {
        method: "POST",
        json: { type, location: location.trim(), ...(coordinates ? { coordinates } : {}) },
      });
      setNotice(type === "in" ? "Clocked in. Have a good shift." : "Clocked out. Hours recorded.");
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">Time clock</h2>
          <p className="text-sm text-ink-500">
            {status?.openShift ? "You are clocked in." : "You are clocked out."}
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-2xl font-bold tabular-nums">{elapsed}</p>
          <p className="text-xs text-ink-500">current shift</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="punch-location">
            Location / station (optional)
          </label>
          <input
            id="punch-location"
            className="input"
            placeholder="Front desk, Studio B…"
            value={location}
            onChange={(event) => setLocation(event.target.value)}
          />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm text-ink-700">
          <input
            type="checkbox"
            checked={shareLocation}
            onChange={(event) => setShareLocation(event.target.checked)}
            className="h-4 w-4"
          />
          Attach my GPS position to this punch
        </label>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          className="btn btn-primary py-4 text-base"
          disabled={busy || status?.openShift === true}
          onClick={() => punch("in")}
        >
          Clock in
        </button>
        <button
          type="button"
          className="btn btn-dark py-4 text-base"
          disabled={busy || status?.openShift !== true}
          onClick={() => punch("out")}
        >
          Clock out
        </button>
      </div>

      {notice ? <p className="mt-3 text-sm font-medium text-emerald-700">{notice}</p> : null}
      {error ? <p className="mt-3 text-sm font-medium text-brand-600">{error}</p> : null}

      {status ? (
        <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-ink-500">
          Pay period {status.period.label}: <strong className="text-ink-900">{status.periodHours.toFixed(2)} h</strong>
        </p>
      ) : null}
    </section>
  );
}

function readPosition(): Promise<{ lat: number; lng: number; accuracy?: number } | undefined> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }),
      // Location is a nice-to-have; never block the punch on it.
      () => resolve(undefined),
      { timeout: 8000, maximumAge: 60_000 },
    );
  });
}
