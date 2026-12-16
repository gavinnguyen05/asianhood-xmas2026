// Server-side validation (also used by the browser for early feedback).
import { isSelectableDay } from "./days";

export const LIMITS = {
  name: 80,
  availabilityNote: 500,
  notes: 1000,
  favoriteFood: 120,
  wishlistItems: 50, // effectively unlimited; just stops absurd submissions
  minWishlistItems: 3,
  itemName: 120,
  itemUrl: 500,
  maxPrice: 10000,
  location: 200,
  time: 60,
  instructions: 2000,
  portraitBytes: 2 * 1024 * 1024,
  portraitMaxSide: 2048,
  photoBytes: 400 * 1024,
  photoMaxSide: 2048,
} as const;

/** Wishlist photo storage path: "<participant id>/<random id>.jpg". */
export const PHOTO_PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

export type WishlistItem = {
  name: string;
  url: string | null;
  price: number | null;
  /** Stored photo, if any. Set by the server; only kept from input on organizer edits. */
  photoPath?: string | null;
};

export const FOOD_OPTIONS = {
  potluck: "Potluck style",
  eat_out: "Eat out beforehand",
  none: "None, I'm broke",
} as const;
export type FoodPreference = keyof typeof FOOD_OPTIONS;
export const isFoodPreference = (v: unknown): v is FoodPreference =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(FOOD_OPTIONS, v);

export type Registration = {
  idempotencyKey: string;
  name: string;
  availability: string[];
  secretSanta: boolean;
  wishlist: WishlistItem[];
  availabilityNote: string | null;
  notes: string | null;
  foodPreference: FoodPreference;
  favoriteFood: string;
};

export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(s: unknown): s is string {
  return typeof s === "string" && UUID_RE.test(s);
}

/** Trim, collapse control characters, enforce length. Returns null for empty. */
export function cleanText(v: unknown, max: number, field: string, errors: string[], multiline = true): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") {
    errors.push(`${field} must be text.`);
    return null;
  }
  // strip control chars except newline/tab in multiline fields
  const stripped = multiline
    ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    : v.replace(/[\u0000-\u001F\u007F]/g, " ");
  const t = stripped.trim();
  if (t.length === 0) return null;
  if (t.length > max) {
    errors.push(`${field} is too long (max ${max} characters).`);
    return null;
  }
  return t;
}

/** Only http and https URLs. Returns the normalized URL or null if invalid. */
export function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s || s.length > LIMITS.itemUrl) return null;
  // allow "example.com/thing" by assuming https, but never other schemes
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
  const candidate = hasScheme ? s : `https://${s}`;
  let u: URL;
  try {
    u = new URL(candidate);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname || !u.hostname.includes(".")) return null;
  if (u.username || u.password) return null;
  return u.toString();
}

/** Price as dollars with up to 2 decimals, 0..maxPrice. Accepts "12", "12.5", "$12.50". */
export function parsePrice(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === "") return null;
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim().replace(/^\$/, "") : null;
  if (s === null || s === "") return s === "" ? null : undefined;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(s)) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.maxPrice) return undefined;
  return Math.round(n * 100) / 100;
}

/** True if obj is a plain object with no keys outside `allowed` (no mass assignment, no surprises). */
export function onlyKeys(obj: unknown, allowed: readonly string[]): obj is Record<string, unknown> {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return false;
  return Object.keys(obj).every((k) => allowed.includes(k));
}

const WISH_KEYS = ["name", "url", "price", "photoPath"] as const;
export const REGISTRATION_KEYS = [
  "idempotencyKey",
  "name",
  "availability",
  "secretSanta",
  "wishlist",
  "availabilityNote",
  "notes",
  "foodPreference",
  "favoriteFood",
] as const;
const EVENT_KEYS = ["finalDate", "finalTime", "location", "instructions", "published"] as const;

export function validateWishlist(raw: unknown, errors: string[]): WishlistItem[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.push("Wishlist must be a list.");
    return [];
  }
  if (raw.length > LIMITS.wishlistItems) {
    errors.push(`Wishlist can have at most ${LIMITS.wishlistItems} items.`);
    return [];
  }
  const out: WishlistItem[] = [];
  raw.forEach((item, i) => {
    const n = i + 1;
    if (!onlyKeys(item, WISH_KEYS)) {
      errors.push(`Wishlist item ${n} is invalid.`);
      return;
    }
    const it = item as Record<string, unknown>;
    const name = cleanText(it.name, LIMITS.itemName, `Wishlist item ${n} name`, errors, false);
    if (!name) {
      if (!errors.some((e) => e.startsWith(`Wishlist item ${n} name`))) errors.push(`Wishlist item ${n} needs a name.`);
      return;
    }
    let url: string | null = null;
    if (it.url !== undefined && it.url !== null && String(it.url).trim() !== "") {
      if (typeof it.url !== "string") {
        errors.push(`Wishlist item ${n} link is invalid.`);
        return;
      }
      url = normalizeUrl(it.url);
      if (!url) {
        errors.push(`Wishlist item ${n} link must be an http(s) web address.`);
        return;
      }
    }
    const price = parsePrice(it.price);
    if (price === undefined) {
      errors.push(`Wishlist item ${n} price must be a dollar amount.`);
      return;
    }
    let photoPath: string | null = null;
    if (it.photoPath !== undefined && it.photoPath !== null && it.photoPath !== "") {
      if (typeof it.photoPath !== "string" || !PHOTO_PATH_RE.test(it.photoPath)) {
        errors.push(`Wishlist item ${n} photo is invalid.`);
        return;
      }
      photoPath = it.photoPath;
    }
    out.push({ name, url, price, photoPath });
  });
  return out;
}

export function validateAvailability(raw: unknown, errors: string[]): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.push("Availability must be a list.");
    return [];
  }
  if (raw.length > 100) {
    errors.push("Too many days.");
    return [];
  }
  for (const d of raw) {
    if (!isSelectableDay(d)) {
      errors.push("Availability contains a day that can't be picked.");
      return [];
    }
  }
  return [...new Set(raw as string[])].sort();
}

export function validateRegistration(input: unknown): Result<Registration> {
  const errors: string[] = [];
  if (!onlyKeys(input, REGISTRATION_KEYS)) return { ok: false, errors: ["Invalid request."] };
  const b = input as Record<string, unknown>;

  if (!isUuid(b.idempotencyKey)) errors.push("Missing submission key.");
  const name = cleanText(b.name, LIMITS.name, "Name", errors, false);
  if (!name && !errors.some((e) => e.startsWith("Name"))) errors.push("Name is required.");

  const availability = validateAvailability(b.availability, errors);

  if (typeof b.secretSanta !== "boolean") errors.push("Secret Santa answer is required.");
  const secretSanta = b.secretSanta === true;

  // The wishlist only applies to people in the Secret Santa.
  let wishlist: WishlistItem[] = [];
  if (secretSanta) {
    const before = errors.length;
    wishlist = validateWishlist(b.wishlist, errors);
    if (errors.length === before && wishlist.length < LIMITS.minWishlistItems) {
      errors.push(`Please enter at least ${LIMITS.minWishlistItems} wishlist items.`);
    }
  }
  const availabilityNote = cleanText(b.availabilityNote, LIMITS.availabilityNote, "Schedule note", errors);
  const notes = cleanText(b.notes, LIMITS.notes, "Concerns", errors);
  if (!isFoodPreference(b.foodPreference)) errors.push("Pick a food option.");
  const favoriteFood = cleanText(b.favoriteFood, LIMITS.favoriteFood, "Favorite food", errors);
  if (!favoriteFood && !errors.some((e) => e.startsWith("Favorite food"))) errors.push("Favorite food is required.");

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      idempotencyKey: (b.idempotencyKey as string).toLowerCase(),
      name: name!,
      availability,
      secretSanta,
      wishlist,
      availabilityNote,
      notes,
      foodPreference: b.foodPreference as FoodPreference,
      favoriteFood: favoriteFood!,
    },
  };
}

/** Checks PNG signature, IHDR, dimensions and size. */
export function validatePng(bytes: Uint8Array): Result<{ width: number; height: number }> {
  if (bytes.length === 0) return { ok: false, errors: ["The drawing is empty."] };
  if (bytes.length > LIMITS.portraitBytes) return { ok: false, errors: ["The drawing file is too large."] };
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || !sig.every((b, i) => bytes[i] === b)) {
    return { ok: false, errors: ["The drawing must be a PNG image."] };
  }
  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType !== "IHDR") return { ok: false, errors: ["The drawing must be a PNG image."] };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width < 16 || height < 16 || width > LIMITS.portraitMaxSide || height > LIMITS.portraitMaxSide) {
    return { ok: false, errors: ["The drawing has an unexpected size."] };
  }
  return { ok: true, value: { width, height } };
}

/** A wishlist photo: the browser re-encodes every photo to a modest JPEG before sending. */
export function validateJpeg(bytes: Uint8Array): Result<{ width: number; height: number }> {
  const bad = { ok: false as const, errors: ["A wishlist photo must be a JPEG image."] };
  if (bytes.length > LIMITS.photoBytes) return { ok: false, errors: ["A wishlist photo is too large."] };
  if (bytes.length < 128 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return bad;
  // walk the segments to the frame header (SOFn) for the image size
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return bad;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break; // end of image / start of scan before a frame header
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) return bad;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      if (width < 16 || height < 16 || width > LIMITS.photoMaxSide || height > LIMITS.photoMaxSide) {
        return { ok: false, errors: ["A wishlist photo has an unexpected size."] };
      }
      return { ok: true, value: { width, height } };
    }
    i += 2 + len;
  }
  return bad;
}

export type EventDetails = {
  finalDate: string | null; // YYYY-MM-DD
  finalTime: string | null; // free text, e.g. "6pm"
  location: string | null;
  instructions: string | null;
  published: boolean;
};

export function validateEventDetails(input: unknown): Result<EventDetails> {
  const errors: string[] = [];
  if (!onlyKeys(input, EVENT_KEYS)) return { ok: false, errors: ["Invalid request."] };
  const b = input as Record<string, unknown>;
  let finalDate: string | null = null;
  if (b.finalDate !== undefined && b.finalDate !== null && b.finalDate !== "") {
    if (typeof b.finalDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.finalDate) || Number.isNaN(Date.parse(b.finalDate))) {
      errors.push("Date must be a valid date.");
    } else finalDate = b.finalDate;
  }
  const finalTime = cleanText(b.finalTime, LIMITS.time, "Time", errors, false);
  const location = cleanText(b.location, LIMITS.location, "Location", errors, false);
  const instructions = cleanText(b.instructions, LIMITS.instructions, "Instructions", errors);
  if (typeof b.published !== "boolean") errors.push("Published must be true or false.");
  if (b.published === true && !finalDate) errors.push("Set a date before publishing.");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { finalDate, finalTime, location, instructions, published: b.published === true } };
}
