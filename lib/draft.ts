// Unfinished registration kept in localStorage. Once the server confirms the
// submission the draft is deleted and a "me" record is kept instead, so this
// browser can show who's coming and edit the response later.
import { sanitizeStrokes, Stroke } from "./drawing";
import { LIMITS } from "./validation";
import { isSelectableDay } from "./days";

export const DRAFT_KEY = "friendsmas-2026-draft";
export const ME_KEY = "friendsmas-2026-me";

export type DraftItem = {
  id: string;
  name: string;
  url: string;
  price: string;
  /** Optional photo as a small JPEG data URL (registration form). */
  photo?: string;
  /** Existing stored photo (organizer edits only; passed back unchanged). */
  photoPath?: string | null;
};

/** Longest single photo data URL we keep (about 110 KB of JPEG). */
export const MAX_PHOTO_DATA_URL = 150_000;
/**
 * All photos together, as data URL characters (about 1.4 MB of JPEG). Keeps the
 * saved draft inside the phone's storage and the upload under Vercel's 4.5 MB cap.
 */
export const PHOTO_BUDGET = 1_900_000;

export const photoTotal = (items: { photo?: string }[]) => items.reduce((n, w) => n + (w.photo?.length ?? 0), 0);

export type Draft = {
  v: 1;
  idempotencyKey: string;
  step: number;
  name: string;
  availability: string[];
  secretSanta: boolean | null;
  wishlist: DraftItem[];
  availabilityNote: string;
  notes: string;
  foodPreference: string | null;
  favoriteFood: string;
  strokes: Stroke[];
  /** Set right before submitting; if the page reloads mid-submit we know to offer a retry. */
  submitting: boolean;
  /** Set when changing an existing registration (its participant id). */
  editingId: string | null;
};

/** This browser's own registration. `key` is the secret that allows editing it. */
export type Me = { id: string; key: string; name: string; draft: Draft };

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // fallback for very old browsers (non-secure contexts)
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16),
  );
}

export function emptyDraft(): Draft {
  return {
    v: 1,
    idempotencyKey: newId(),
    step: 0,
    name: "",
    availability: [],
    secretSanta: null,
    wishlist: padWishlist([]),
    availabilityNote: "",
    notes: "",
    foodPreference: null,
    favoriteFood: "",
    strokes: [],
    submitting: false,
    editingId: null,
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export function blankItem(): DraftItem {
  return { id: newId(), name: "", url: "", price: "", photo: "" };
}

/** The wishlist step always shows the required number of gift rows. */
export const REQUIRED_GIFTS = 3;

export function padWishlist(items: DraftItem[]): DraftItem[] {
  const out = items.slice();
  while (out.length < REQUIRED_GIFTS) out.push(blankItem());
  return out;
}

export function hasDraft(): boolean {
  try {
    return localStorage.getItem(DRAFT_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return emptyDraft();
    return sanitizeDraft(JSON.parse(raw));
  } catch {
    return emptyDraft();
  }
}

function sanitizeDraft(raw: unknown): Draft {
  try {
    const d = raw as Partial<Draft>;
    if (d.v !== 1 || typeof d.idempotencyKey !== "string") return emptyDraft();
    return {
      v: 1,
      idempotencyKey: d.idempotencyKey,
      step: Number.isInteger(d.step) ? Math.max(0, Math.min(10, d.step as number)) : 0,
      name: str(d.name, 200),
      availability: Array.isArray(d.availability) ? d.availability.filter(isSelectableDay) : [],
      secretSanta: typeof d.secretSanta === "boolean" ? d.secretSanta : null,
      wishlist: padWishlist(
        Array.isArray(d.wishlist)
          ? d.wishlist.slice(0, LIMITS.wishlistItems).map((w) => ({
              id: typeof w?.id === "string" ? w.id : newId(),
              name: str(w?.name, 200),
              url: str(w?.url, 600),
              price: str(w?.price, 20),
              photo:
                typeof w?.photo === "string" && w.photo.startsWith("data:image/jpeg;base64,") && w.photo.length <= MAX_PHOTO_DATA_URL
                  ? w.photo
                  : "",
            }))
          : [],
      ),
      availabilityNote: str(d.availabilityNote, 1000),
      notes: str(d.notes, 2000),
      foodPreference: typeof d.foodPreference === "string" ? d.foodPreference : null,
      favoriteFood: str(d.favoriteFood, 200),
      strokes: sanitizeStrokes(d.strokes),
      submitting: d.submitting === true,
      editingId: typeof d.editingId === "string" ? d.editingId : null,
    };
  } catch {
    return emptyDraft();
  }
}

export function loadMe(): Me | null {
  try {
    const raw = localStorage.getItem(ME_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as Partial<Me>;
    if (typeof m.id !== "string" || typeof m.key !== "string") return null;
    return { id: m.id, key: m.key, name: typeof m.name === "string" ? m.name : "", draft: sanitizeDraft(m.draft) };
  } catch {
    return null;
  }
}

export function saveMe(m: Me) {
  try {
    localStorage.setItem(ME_KEY, JSON.stringify(m));
  } catch {
    /* storage full or blocked: editing later won't be possible from here */
  }
}

export function saveDraft(d: Draft): boolean {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    return true;
  } catch {
    return false; // storage full or blocked; the form still works in memory
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
