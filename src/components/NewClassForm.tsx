"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client";

type Instructor = { id: string; name: string };

const EMPTY = {
  name: "",
  date: "",
  startTime: "17:00",
  endTime: "18:00",
  maxCapacity: "20",
  teacherId: "",
  location: "",
  description: "",
};

/** Admin form for adding a custom class to the schedule. */
export function NewClassForm({ onCreated }: { onCreated: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || instructors.length > 0) return;
    api<{ instructors: Instructor[] }>("/api/instructors")
      .then((result) => setInstructors(result.instructors))
      .catch(() => setInstructors([]));
  }, [open, instructors.length]);

  const set = (key: keyof typeof EMPTY) => (event: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/classes", {
        method: "POST",
        json: {
          name: form.name,
          date: form.date,
          startTime: form.startTime,
          endTime: form.endTime,
          maxCapacity: Number(form.maxCapacity),
          location: form.location,
          description: form.description,
          ...(form.teacherId ? { teacherId: form.teacherId } : {}),
        },
      });
      onCreated(form.name);
      setForm(EMPTY);
      setOpen(false);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-primary w-full justify-center sm:w-auto" onClick={() => setOpen(true)}>
        + Add a class
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-3 p-4">
      <h3 className="font-bold">Add a class</h3>
      <div>
        <label className="label" htmlFor="nc-name">Class name</label>
        <input id="nc-name" className="input" required value={form.name} onChange={set("name")} placeholder="Belt testing" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-2">
          <label className="label" htmlFor="nc-date">Date</label>
          <input id="nc-date" type="date" className="input" required value={form.date} onChange={set("date")} />
        </div>
        <div>
          <label className="label" htmlFor="nc-start">Starts</label>
          <input id="nc-start" type="time" className="input" required value={form.startTime} onChange={set("startTime")} />
        </div>
        <div>
          <label className="label" htmlFor="nc-end">Ends</label>
          <input id="nc-end" type="time" className="input" required value={form.endTime} onChange={set("endTime")} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="nc-cap">Spots</label>
          <input id="nc-cap" inputMode="numeric" className="input" required value={form.maxCapacity} onChange={set("maxCapacity")} />
        </div>
        <div>
          <label className="label" htmlFor="nc-teacher">Instructor</label>
          <select id="nc-teacher" className="select" value={form.teacherId} onChange={set("teacherId")}>
            <option value="">Leave open</option>
            {instructors.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="nc-loc">Location (optional)</label>
        <input id="nc-loc" className="input" value={form.location} onChange={set("location")} placeholder="Main floor" />
      </div>
      <div>
        <label className="label" htmlFor="nc-desc">Description (optional)</label>
        <textarea id="nc-desc" className="input" rows={2} value={form.description} onChange={set("description")} />
      </div>
      {error ? <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Adding…" : "Add class"}
        </button>
      </div>
    </form>
  );
}
