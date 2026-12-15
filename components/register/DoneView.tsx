"use client";

import { RefObject, useEffect, useState } from "react";
import type { Me } from "@/lib/draft";

type Props = {
  me: Me;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onEdit: () => void;
  onNew: () => void;
};

/** After registering: who's coming so far, what happens next, and a way to edit. */
export default function DoneView({ me, headingRef, onEdit, onNew }: Props) {
  const [names, setNames] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/attendees", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: me.id, key: me.key }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const b = (await r.json()) as { names?: unknown };
        if (!cancelled) setNames(Array.isArray(b.names) ? b.names.filter((n): n is string => typeof n === "string") : []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [me.id, me.key]);

  return (
    <section className="done step-enter" aria-live="polite">
      <img className="done-logo" src="/logo.png" alt="" width={140} height={140} />
      <h1 ref={headingRef} tabIndex={-1} style={{ outline: "none" }}>
        You&apos;re in{me.name ? `, ${me.name}` : ""}!
      </h1>

      <h2>Who&apos;s coming so far</h2>
      {names === null && !failed ? <p className="muted">Loading…</p> : null}
      {failed ? <p className="muted">Couldn&apos;t load the list right now. Try again later.</p> : null}
      {names ? (
        <>
          <p className="muted small">{names.length === 1 ? "1 person" : `${names.length} people`}</p>
          <ol className="coming">
            {names.map((n, i) => (
              <li key={`${i}-${n}`}>{n}</li>
            ))}
          </ol>
        </>
      ) : null}

      <div className="done-next">
        <p>Stay tuned for the date announcement and Secret Santa assignments.</p>
        <p>If you have any concerns, reach out to Gavin.</p>
      </div>

      <button type="button" className="btn btn-go" onClick={onEdit}>
        Edit response
      </button>
      <p className="hint" style={{ marginTop: 18 }}>
        <button type="button" className="btn-link small" onClick={onNew}>
          Register someone else on this device
        </button>
      </p>
    </section>
  );
}
