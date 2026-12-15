"use client";

import { useMemo, useState } from "react";
import DayPicker from "@/components/DayPicker";
import { aggregate, bestDays, FIXED_TIME_LABEL, longDateLabel, shortDateLabel } from "@/lib/days";
import type { AdminData } from "./api";

export default function HeatmapTab({ data }: { data: AdminData }) {
  const { participants } = data;
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);

  const included = useMemo(() => participants.filter((p) => !excluded.has(p.id)), [participants, excluded]);

  const { counts, max, best, top, agg } = useMemo(() => {
    const rows = participants.flatMap((p) => p.availability.map((date) => ({ participantId: p.id, date })));
    const agg = aggregate(rows, included);
    const counts = new Map<string, number>();
    let max = 0;
    for (const s of agg.values()) {
      counts.set(s.date, s.count);
      if (s.count > max) max = s.count;
    }
    const best = new Set(max > 0 ? [...agg.values()].filter((s) => s.count === max).map((s) => s.date) : []);
    return { counts, max, best, top: bestDays(agg, 8), agg };
  }, [participants, included]);

  const freeIds = picked ? new Set(agg.get(picked)?.ids ?? []) : new Set<string>();

  const toggle = (id: string) =>
    setExcluded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div>
      <div className="spread">
        <strong>Show</strong>
        <div className="row small">
          <button type="button" className="btn-link" onClick={() => setExcluded(new Set())}>
            Everyone
          </button>
          <button type="button" className="btn-link" onClick={() => setExcluded(new Set(participants.map((p) => p.id)))}>
            Nobody
          </button>
        </div>
      </div>
      <div className="people-filter">
        {participants.length === 0 ? <span className="muted">Nobody registered yet.</span> : null}
        {participants.map((p) => (
          <label key={p.id}>
            <input type="checkbox" checked={!excluded.has(p.id)} onChange={() => toggle(p.id)} />
            {p.name}
          </label>
        ))}
      </div>

      <div className="heat-layout">
        <div style={{ minWidth: 0 }}>
          <div className="legend">
            <span>
              <i className="heat-1" />
              Few
            </span>
            <span>
              <i className="heat-5" />
              Most
            </span>
            <span>
              <i style={{ boxShadow: "inset 0 0 0 3px var(--gold)", background: "var(--paper)" }} />
              Best
            </span>
          </div>
          <DayPicker
            mode="heat"
            counts={counts}
            max={max}
            best={best}
            picked={picked}
            onPick={(d) => setPicked((p) => (p === d ? null : d))}
          />
          <p className="hint">
            {included.length} of {participants.length} people shown. Evenings, {FIXED_TIME_LABEL}.
          </p>
        </div>

        <aside className="side" aria-live="polite">
          {picked ? (
            <>
              <h3>{longDateLabel(picked)}</h3>
              <p>
                {freeIds.size} of {included.length} free
              </p>
              <strong>Free</strong>
              <ul>
                {included.filter((p) => freeIds.has(p.id)).map((p) => (
                  <li key={p.id}>{p.name}</li>
                ))}
                {freeIds.size === 0 ? <li className="muted">Nobody</li> : null}
              </ul>
              <strong>Not free</strong>
              <ul>
                {included.filter((p) => !freeIds.has(p.id)).map((p) => (
                  <li key={p.id}>{p.name}</li>
                ))}
                {included.length - freeIds.size === 0 ? <li className="muted">Nobody</li> : null}
              </ul>
              <button type="button" className="btn btn-small" onClick={() => setPicked(null)}>
                Close
              </button>
              <hr />
            </>
          ) : (
            <p className="muted">Click a day to see who&apos;s free.</p>
          )}

          <h3>Best days</h3>
          {top.length ? (
            <ol style={{ paddingLeft: 20 }}>
              {top.map((s) => (
                <li key={s.date}>
                  <button type="button" className="btn-link" onClick={() => setPicked(s.date)}>
                    {shortDateLabel(s.date)}
                  </button>{" "}
                  <span className="muted">
                    {s.count}/{included.length}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No availability yet.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
