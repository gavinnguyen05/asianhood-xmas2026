"use client";

import { useEffect, useRef } from "react";
import { calendarWeeks, dateLabel, isDisabledDate, longDateLabel, selectableDays } from "@/lib/days";

type SelectProps = {
  mode: "select";
  value: string[];
  onChange: (next: string[]) => void;
};

type HeatProps = {
  mode: "heat";
  counts: Map<string, number>;
  max: number;
  best: Set<string>;
  picked: string | null;
  onPick: (date: string) => void;
};

type Props = SelectProps | HeatProps;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKS = calendarWeeks();

function heatClass(count: number, max: number) {
  if (count <= 0 || max <= 0) return "heat-0";
  return `heat-${Math.max(1, Math.ceil((count / max) * 5))}`;
}

export default function DayPicker(props: Props) {
  const selected = props.mode === "select" ? new Set(props.value) : null;
  // Desktop drag: every day between the first and the current one is added
  // (or removed, if the first day was already selected). Dragging back shrinks it.
  const paint = useRef<{ start: string; current: string; adding: boolean; base: string[] } | null>(null);
  const suppressClick = useRef(false);
  const onChangeRef = useRef<(next: string[]) => void>(() => {});
  if (props.mode === "select") onChangeRef.current = props.onChange;

  const paintTo = (date: string) => {
    const p = paint.current;
    if (!p) return;
    p.current = date;
    const [from, to] = p.start < date ? [p.start, date] : [date, p.start];
    const next = new Set(p.base);
    for (const d of selectableDays()) {
      if (d < from || d > to) continue;
      if (p.adding) next.add(d);
      else next.delete(d);
    }
    onChangeRef.current([...next].sort());
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!paint.current) return;
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest?.("[data-date]") as HTMLElement | null;
      const d = el?.dataset.date;
      if (d && d !== paint.current.current) paintTo(d);
    };
    const end = () => {
      paint.current = null;
      // the click that follows pointerup (if any) is skipped; then reset
      window.setTimeout(() => (suppressClick.current = false), 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (date: string) => {
    if (props.mode !== "select" || isDisabledDate(date)) return;
    const next = new Set(props.value);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    props.onChange([...next].sort());
  };

  return (
    <div className={`cal cal-${props.mode}`}>
      <p className="cal-title" aria-hidden="true">
        December 2026 <span className="cal-title-sep">–</span> January 2027
      </p>
      <div
        className={`days days-${props.mode}`}
        role="group"
        aria-label={props.mode === "select" ? "Days you're free, December 2026 to January 2027" : "Availability by day"}
      >
        {WEEKDAYS.map((w) => (
          <div key={w} className="days-head" aria-hidden="true">
            {w}
          </div>
        ))}
        {WEEKS.flat().map((date, i) => {
          if (!date) return <div key={`empty-${i}`} className="day-empty" aria-hidden="true" />;
          const l = dateLabel(date);
          const off = isDisabledDate(date);
          // only the first of a month is labelled, so the Dec -> Jan change is clear
          const label = (
            <>
              {l.day === 1 ? <span className="day-month">{l.month}</span> : null}
              <span className="day-num">{l.day}</span>
            </>
          );

          if (off) {
            return (
              <div key={date} className="day day-off" aria-label={`${longDateLabel(date)}, not available`} role="img">
                {label}
              </div>
            );
          }

          if (props.mode === "select") {
            const on = selected!.has(date);
            return (
              <button
                key={date}
                type="button"
                className={`day${on ? " day-on" : ""}`}
                aria-pressed={on}
                data-date={date}
                aria-label={longDateLabel(date)}
                onPointerDown={(e) => {
                  if (e.pointerType !== "mouse" || e.button !== 0) return;
                  e.preventDefault();
                  paint.current = { start: date, current: "", adding: !on, base: props.value };
                  suppressClick.current = true;
                  paintTo(date);
                }}
                onClick={() => {
                  // mouse presses were handled on pointerdown; this covers taps and keyboard
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return;
                  }
                  toggle(date);
                }}
              >
                {label}
              </button>
            );
          }

          const n = props.counts.get(date) ?? 0;
          const cls = ["day", heatClass(n, props.max)];
          if (props.best.has(date)) cls.push("day-best");
          if (props.picked === date) cls.push("day-picked");
          return (
            <button
              key={date}
              type="button"
              className={cls.join(" ")}
              aria-label={`${longDateLabel(date)}, ${n} free`}
              aria-pressed={props.picked === date}
              onClick={() => props.onPick(date)}
            >
              {label}
              <span className="day-count">{n}</span>
            </button>
          );
        })}
      </div>
      {props.mode === "select" ? (
        <ul className="cal-legend" aria-hidden="true">
          <li>
            <span className="swatch" /> Available
          </li>
          <li>
            <span className="swatch swatch-on" /> Selected
          </li>
          <li>
            <span className="swatch swatch-off" /> Unavailable
          </li>
        </ul>
      ) : null}
    </div>
  );
}
