"use client";

import { useState } from "react";
import { longDateLabel, RANGE_START } from "@/lib/days";
import { LIMITS } from "@/lib/validation";
import { AdminData, api } from "./api";

type Props = { data: AdminData; token: string; reload: () => Promise<void> };

export default function EventTab({ data, token, reload }: Props) {
  const s = data.settings;
  const [finalDate, setDate] = useState(s.finalDate ?? "");
  const [finalTime, setTime] = useState(s.finalTime ?? "");
  const [location, setLocation] = useState(s.location ?? "");
  const [instructions, setInstructions] = useState(s.instructions ?? "");
  const [published, setPublished] = useState(s.published);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api(token, "/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({ event: { finalDate: finalDate || null, finalTime, location, instructions, published } }),
      });
      setMessage(published ? "Saved. It's on the invitation now." : "Saved. Not shown on the invitation.");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} style={{ maxWidth: 560 }}>
      <p className="muted">
        {s.published && s.finalDate
          ? `Published: ${longDateLabel(s.finalDate)}${s.finalTime ? `, ${s.finalTime}` : ""}${s.location ? `, ${s.location}` : ""}.`
          : "Not published. The invitation says Date TBD."}
      </p>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="date">Date</label>
          <input id="date" type="date" className="input" min={RANGE_START} value={finalDate} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="time">Time</label>
          <input id="time" className="input" placeholder="After 7:00pm" maxLength={LIMITS.time} value={finalTime} onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="location">Location</label>
        <input id="location" className="input" maxLength={LIMITS.location} value={location} onChange={(e) => setLocation(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="instructions">Instructions</label>
        <textarea id="instructions" className="textarea" maxLength={LIMITS.instructions} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
      </div>
      <div className="field">
        <label className="checkbox">
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} /> Show on the invitation
        </label>
      </div>
      {error ? <div className="error-box">{error}</div> : null}
      {message ? <p role="status">{message}</p> : null}
      <button type="submit" className="btn btn-go" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
