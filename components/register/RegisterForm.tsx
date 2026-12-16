"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DayPicker from "@/components/DayPicker";
import DrawPad from "./DrawPad";
import WishlistEditor from "./WishlistEditor";
import DoneView from "./DoneView";
import {
  clearDraft,
  Draft,
  emptyDraft,
  hasDraft,
  loadDraft,
  loadMe,
  Me,
  padWishlist,
  REQUIRED_GIFTS,
  saveDraft,
  saveMe,
} from "@/lib/draft";
import { exportPng, hasInk } from "@/lib/drawing";
import { dataUrlToBlob } from "@/lib/photo";
import { FIXED_TIME_LABEL } from "@/lib/days";
import { FOOD_OPTIONS, isFoodPreference, LIMITS, normalizeUrl, parsePrice } from "@/lib/validation";

type StepId = "name" | "availability" | "santa" | "wishlist" | "draw" | "info";

const TITLES: Record<StepId, string> = {
  name: "Name",
  availability: "Availability",
  santa: "Secret Santa?",
  wishlist: "Wishlist",
  draw: "Draw a self-portrait",
  info: "Any concerns?",
};

const BUDGET = 20;

export default function RegisterForm() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<Me | null>(null);
  const [interrupted, setInterrupted] = useState(false);
  const [touch, setTouch] = useState<boolean | null>(null);
  const submitLock = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Load the draft once, on the client.
  useEffect(() => {
    // Already registered from this browser and not in the middle of an edit: show the list.
    const me = loadMe();
    const showDone = me !== null && !hasDraft();
    if (showDone) setDone(me);
    const d = showDone ? emptyDraft() : loadDraft();
    if (d.submitting) {
      setInterrupted(true);
      d.submitting = false;
    }
    setDraft(d);
    // the tap hint is only shown on touch screens
    const mq = window.matchMedia("(pointer: coarse)");
    setTouch(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setTouch(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Persist the draft (debounced).
  useEffect(() => {
    if (!draft || done) return;
    const t = window.setTimeout(() => saveDraft(draft), 250);
    return () => window.clearTimeout(t);
  }, [draft, done]);

  // Warn before leaving mid-submit.
  useEffect(() => {
    if (!submitting) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [submitting]);

  const steps: StepId[] = useMemo(
    () =>
      draft?.secretSanta === false
        ? ["name", "availability", "santa", "info"]
        : ["name", "availability", "santa", "wishlist", "draw", "info"],
    [draft?.secretSanta],
  );

  const stepIndex = draft ? Math.min(draft.step, steps.length - 1) : 0;
  const stepId = steps[stepIndex];

  // Move focus to the step heading on step change (not on first load).
  useEffect(() => {
    if (!draft) return;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    headingRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex, done]);

  if (!draft) return <p className="muted">Loading…</p>;

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const go = (i: number) => {
    setErrors([]);
    setItemErrors({});
    set({ step: Math.max(0, Math.min(steps.length - 1, i)) });
  };

  const giftsNamed = draft.wishlist.filter((w) => w.name.trim()).length;

  /** Client-side check of the current step. The server checks everything again. */
  const checkStep = (): boolean => {
    const errs: string[] = [];
    if (stepId === "name") {
      const n = draft.name.trim();
      if (!n) errs.push("Enter your name.");
      else if (n.length > LIMITS.name) errs.push(`Name is too long (max ${LIMITS.name}).`);
    }
    if (stepId === "santa" && draft.secretSanta === null) errs.push("Pick Yes or No.");
    if (stepId === "wishlist") {
      // Continue stays disabled until enough gifts have names, so only the
      // per-gift problems (bad link or price, link without a name) are shown, inline.
      const items = draft.wishlist.filter((w) => w.name.trim() || w.url.trim() || w.price.trim());
      const ie: Record<string, string> = {};
      for (const w of items) {
        if (!w.name.trim()) ie[w.id] = "Add a name for this gift.";
        else if (w.url.trim() && !normalizeUrl(w.url)) ie[w.id] = "The link must be a normal web address (http or https).";
        else if (parsePrice(w.price) === undefined) ie[w.id] = "Price must be a dollar amount, like 15 or 12.50.";
      }
      setItemErrors(ie);
      if (Object.keys(ie).length) {
        setErrors([]);
        return false;
      }
      if (items.length < LIMITS.minWishlistItems) return false;
      // drop extra rows that were left completely blank
      if (items.length !== draft.wishlist.length) set({ wishlist: padWishlist(items) });
    }
    if (stepId === "draw" && !hasInk(draft.strokes)) errs.push("Draw something first.");
    if (stepId === "availability" && draft.availabilityNote.length > LIMITS.availabilityNote) {
      errs.push(`Schedule notes are too long (max ${LIMITS.availabilityNote} characters).`);
    }
    if (stepId === "info") {
      if (!draft.favoriteFood.trim()) errs.push("Tell us your favorite food.");
      else if (draft.favoriteFood.length > LIMITS.favoriteFood) errs.push("Favorite food is too long.");
      if (!isFoodPreference(draft.foodPreference)) errs.push("Pick potluck, eat out, or none.");
      if (draft.notes.length > LIMITS.notes) errs.push("That's too long.");
    }
    setErrors(errs);
    return errs.length === 0;
  };

  const next = () => {
    if (!checkStep()) return;
    go(stepIndex + 1);
  };

  const submit = async () => {
    if (submitLock.current) return; // double-click guard
    if (!checkStep()) return;
    submitLock.current = true;
    setSubmitting(true);
    setErrors([]);
    setInterrupted(false);
    const snapshot = { ...draft, submitting: true };
    saveDraft(snapshot);

    try {
      const santa = draft.secretSanta === true;
      const gifts = santa ? draft.wishlist.filter((w) => w.name.trim()) : [];
      const payload = {
        idempotencyKey: draft.idempotencyKey,
        name: draft.name,
        availability: draft.availability,
        secretSanta: santa,
        wishlist: gifts.map((w) => ({ name: w.name, url: w.url.trim() || null, price: w.price.trim() || null })),
        availabilityNote: draft.availabilityNote,
        notes: draft.notes,
        foodPreference: draft.foodPreference,
        favoriteFood: draft.favoriteFood,
      };
      const form = new FormData();
      form.append("data", JSON.stringify(payload));
      if (santa) form.append("portrait", await exportPng(draft.strokes), "portrait.png");
      gifts.forEach((w, i) => {
        if (w.photo) form.append(`photo-${i}`, dataUrlToBlob(w.photo), `gift-${i + 1}.jpg`);
      });

      const res = draft.editingId
        ? await fetch(`/api/register/${draft.editingId}`, { method: "PUT", body: form })
        : await fetch("/api/register", { method: "POST", body: form });
      let body: { ok?: boolean; id?: string; errors?: string[] } = {};
      try {
        body = await res.json();
      } catch {
        /* non-JSON error page */
      }
      if (!res.ok || !body.ok) {
        throw new Error((body.errors ?? []).join("\n") || `The server said no (error ${res.status}). Try again.`);
      }
      const me: Me = {
        id: body.id ?? draft.editingId ?? "",
        key: draft.idempotencyKey,
        name: draft.name.trim(),
        draft: { ...draft, step: 0, submitting: false, editingId: null },
      };
      saveMe(me);
      clearDraft();
      setDone(me);
    } catch (e) {
      const msg =
        e instanceof TypeError
          ? "Couldn't reach the server. Check your connection and try again. Your answers are still saved here."
          : (e as Error).message;
      setErrors(msg.split("\n"));
      saveDraft({ ...draft, submitting: false });
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <DoneView
        me={done}
        headingRef={headingRef}
        onEdit={() => {
          setErrors([]);
          setItemErrors({});
          setInterrupted(false);
          setDraft({ ...done.draft, step: 0, submitting: false, editingId: done.id, idempotencyKey: done.key });
          setDone(null);
        }}
        onNew={() => {
          setDraft(emptyDraft());
          setDone(null);
        }}
      />
    );
  }

  const isLast = stepIndex === steps.length - 1;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (isLast) submit();
        else next();
      }}
      noValidate
    >
      {draft.editingId ? (
        <p className="editing-note">
          Editing your response.{" "}
          <button
            type="button"
            className="btn-link small"
            onClick={() => {
              clearDraft();
              const me = loadMe();
              if (me) setDone(me);
            }}
          >
            Cancel
          </button>
        </p>
      ) : null}

      <div className="progress" aria-label={`Step ${stepIndex + 1} of ${steps.length}`}>
        <span>
          {stepIndex + 1}/{steps.length}
        </span>
        <div className="progress-bar" aria-hidden="true">
          <span style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
        </div>
      </div>

      {/* keyed by step so each question fades in when you arrive at it */}
      <div key={stepId} className="step-enter">
      <h1 ref={headingRef} tabIndex={-1} style={{ outline: "none" }}>
        {TITLES[stepId]}
      </h1>

      {interrupted ? (
        <div className="error-box" role="status">
          The page reloaded while sending. Submit again; it won&apos;t be counted twice.
        </div>
      ) : null}

      {stepId === "name" ? (
        <div className="field">
          <p className="lead">
            Make sure it is your <strong>REAL NAME</strong>.
          </p>
          <label htmlFor="name">Your name</label>
          <input
            id="name"
            className="input"
            autoComplete="name"
            maxLength={LIMITS.name}
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
            autoFocus
          />
        </div>
      ) : null}

      {stepId === "availability" ? (
        <div>
          <p className="lead">
            Select the days you&apos;re free <strong>{FIXED_TIME_LABEL}</strong>
            {touch ? (
              <>
                <br />
                Tap a day to select it. Tap again to undo.
              </>
            ) : null}
          </p>
          <DayPicker mode="select" value={draft.availability} onChange={(availability) => set({ availability })} />
          <div className="spread" style={{ marginTop: 12 }}>
            <span className="hint" style={{ margin: 0 }}>
              {draft.availability.length} {draft.availability.length === 1 ? "day" : "days"} selected
            </span>
            <button type="button" className="btn btn-small" onClick={() => set({ availability: [] })} disabled={!draft.availability.length}>
              Clear
            </button>
          </div>
          <div className="field schedule-note">
            <label htmlFor="availabilityNote">
              Schedule notes <span className="optional">(optional)</span>
            </label>
            <textarea
              id="availabilityNote"
              className="textarea"
              rows={2}
              maxLength={LIMITS.availabilityNote}
              placeholder="e.g. I can only do weekends, or I might be late on the 22nd"
              value={draft.availabilityNote}
              onChange={(e) => set({ availabilityNote: e.target.value })}
            />
          </div>
        </div>
      ) : null}

      {stepId === "santa" ? (
        <div>
          <p>Do you want to be in the Secret Santa? Budget is ${BUDGET}.</p>
          <div className="choice" role="group" aria-label="Secret Santa">
            <button
              type="button"
              className="btn"
              aria-pressed={draft.secretSanta === true}
              onClick={() => {
                set({ secretSanta: true });
                setErrors([]);
              }}
            >
              Yes
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={draft.secretSanta === false}
              onClick={() => {
                set({ secretSanta: false });
                setErrors([]);
              }}
            >
              No
            </button>
          </div>
        </div>
      ) : null}

      {stepId === "wishlist" ? (
        <div className="notepad">
          <p className="wish-intro">
            Secret Santa budget: <strong>${BUDGET}</strong>
          </p>
          <div className="wish-status">
            <span>
              What are some items that you have been wanting?
              <br />
              <span className="req" aria-hidden="true">*</span>Please list at least {REQUIRED_GIFTS}
            </span>
            <span className={giftsNamed >= REQUIRED_GIFTS ? "wish-count done" : "wish-count"} aria-live="polite">
              {giftsNamed >= REQUIRED_GIFTS ? `${giftsNamed} added` : `${giftsNamed}/${REQUIRED_GIFTS} added`}
            </span>
          </div>
          <WishlistEditor
            items={draft.wishlist}
            onChange={(wishlist) => {
              set({ wishlist: padWishlist(wishlist) });
              if (Object.keys(itemErrors).length) setItemErrors({});
            }}
            errors={itemErrors}
            minRows={REQUIRED_GIFTS}
            photos
          />
        </div>
      ) : null}

      {stepId === "draw" ? <DrawPad strokes={draft.strokes} onChange={(strokes) => {
            set({ strokes });
            setErrors([]);
          }} /> : null}

      {stepId === "info" ? (
        <>
        <div className="field">
          <label htmlFor="favorite-food">
            What&apos;s your favorite food? <span className="req" aria-hidden="true">*</span>
            <span className="sr-only">(required)</span>
          </label>
          <input
            id="favorite-food"
            className="input"
            required
            aria-required="true"
            maxLength={LIMITS.favoriteFood}
            value={draft.favoriteFood}
            onChange={(e) => set({ favoriteFood: e.target.value })}
          />
        </div>
        <fieldset className="food">
          <legend>
            Would you prefer potluck style, eat out beforehand, or none because you&apos;re broke?{" "}
            <span className="req" aria-hidden="true">*</span>
            <span className="sr-only">(required)</span>
          </legend>
          <div className="choice food-choice" role="group">
            {(Object.keys(FOOD_OPTIONS) as (keyof typeof FOOD_OPTIONS)[]).map((k) => (
              <button
                key={k}
                type="button"
                className="btn"
                aria-pressed={draft.foodPreference === k}
                onClick={() => {
                  set({ foodPreference: k });
                  setErrors([]);
                }}
              >
                {FOOD_OPTIONS[k]}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor="notes">
            Anything you want us to know? <span className="optional">(optional)</span>
          </label>
          <textarea
            id="notes"
            className="textarea"
            rows={4}
            maxLength={LIMITS.notes}
            value={draft.notes}
            onChange={(e) => set({ notes: e.target.value })}
          />
        </div>
        </>
      ) : null}
      </div>

      {errors.length ? (
        <div className="error-box" role="alert">
          {errors.length === 1 ? (
            errors[0]
          ) : (
            <ul>
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <div className="step-nav">
        <button type="button" className="btn" onClick={() => go(stepIndex - 1)} disabled={stepIndex === 0 || submitting}>
          Back
        </button>
        {isLast ? (
          <button type="submit" className="btn btn-primary" disabled={submitting} aria-busy={submitting}>
            {submitting ? "Sending…" : draft.editingId ? "Save changes" : "Submit"}
          </button>
        ) : (
          <button type="submit" className="btn btn-go" disabled={stepId === "wishlist" && giftsNamed < REQUIRED_GIFTS}>
            Continue
          </button>
        )}
      </div>

      {!draft.editingId && stepIndex === 0 && (draft.name || draft.availability.length || draft.strokes.length) ? (
        <p className="hint" style={{ marginTop: 18 }}>
          <button
            type="button"
            className="btn-link small"
            onClick={() => {
              clearDraft();
              setDraft(emptyDraft());
              setErrors([]);
            }}
          >
            Start over
          </button>
        </p>
      ) : null}
    </form>
  );
}
