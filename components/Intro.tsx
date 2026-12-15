"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Star } from "./Doodles";

const KEY = "friendsmas-intro-seen";
const PLAY_MS = 4300; // spin in, words slam in, sparkle, zoom out
const STILL_MS = 1600; // reduced motion: plain title card, then cut
const LEAVE_MS = 350;

type Phase = "checking" | "play" | "still" | "leaving" | "done";

export default function Intro() {
  const [phase, setPhase] = useState<Phase>("checking");
  const timers = useRef<number[]>([]);

  const finish = useCallback((animate: boolean) => {
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (!animate) {
      setPhase("done");
      return;
    }
    setPhase("leaving");
    timers.current.push(window.setTimeout(() => setPhase("done"), LEAVE_MS));
  }, []);

  const start = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setPhase("still");
      timers.current.push(window.setTimeout(() => finish(false), STILL_MS));
    } else {
      setPhase("play");
      timers.current.push(window.setTimeout(() => finish(true), PLAY_MS));
    }
  }, [finish]);

  // Secret replay: type "hohoho" anywhere, or tap the page title three times.
  useEffect(() => {
    if (phase !== "done") return;
    const replay = () => {
      delete document.documentElement.dataset.intro;
      start();
    };
    let typed = "";
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key.length !== 1) return;
      typed = (typed + e.key.toLowerCase()).slice(-6);
      if (typed === "hohoho") {
        typed = "";
        replay();
      }
    };
    let taps: number[] = [];
    const onClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.("[data-intro-replay]")) return;
      const now = Date.now();
      taps = [...taps.filter((x) => now - x < 900), now];
      if (taps.length >= 3) {
        taps = [];
        replay();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, [phase, start]);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === "1";
    } catch {
      /* private mode: just play it */
    }
    if (seen) {
      setPhase("done");
      return;
    }
    start();
    const t = timers;
    return () => t.current.forEach(clearTimeout);
  }, [start]);

  useEffect(() => {
    if (phase === "done" || phase === "checking") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") finish(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, finish]);

  if (phase === "done") return null;

  const cls = ["intro", phase === "play" ? "intro-play" : "", phase === "leaving" ? "intro-leaving intro-play" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={cls} role="dialog" aria-label="An Asianhood Christmas 2026" onClick={() => finish(false)}>
      <div className="intro-stage">
        <div className="intro-rays" aria-hidden="true" />
        <div className="intro-card">
          <img className="logo intro-logo" src="/logo.png" alt="" width={200} height={200} />
          <p className="intro-title">
            <span className="intro-word w1">An Asianhood</span>{" "}
            <span className="intro-word w2">Christmas</span>{" "}
            <span className="intro-word w3">2026</span>
          </p>
        </div>
        <Star className="intro-sparkle s1" size={34} />
        <Star className="intro-sparkle s2" size={26} />
        <Star className="intro-sparkle s3" size={30} />
        <Star className="intro-sparkle s4" size={24} />
      </div>
      <button
        type="button"
        className="btn btn-small intro-skip"
        onClick={(e) => {
          e.stopPropagation();
          finish(false);
        }}
        autoFocus
      >
        Skip
      </button>
    </div>
  );
}
