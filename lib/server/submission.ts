import "server-only";
import { cleanJpeg, cleanPng } from "../images";
import { validateJpeg, validatePng, validateRegistration, type Registration } from "../validation";
import type { Photos } from "./types";

// drawing + wishlist photos; stays under Vercel's 4.5 MB request limit
export const MAX_BODY = 4 * 1024 * 1024;

export function err(status: number, errors: string[] | string) {
  return Response.json({ errors: Array.isArray(errors) ? errors : [errors] }, { status });
}

/** Reads and validates a registration form post (JSON "data" + optional "portrait" PNG). */
export async function readSubmission(
  req: Request,
): Promise<{ ok: true; reg: Registration; form: FormData } | { ok: false; res: Response }> {
  // Browsers always send a length for form posts; refusing streams without one
  // means the size is known before anything is read.
  const len = Number(req.headers.get("content-length"));
  if (!Number.isFinite(len) || len <= 0) return { ok: false, res: err(411, "Invalid submission.") };
  if (len > MAX_BODY) return { ok: false, res: err(413, "The submission is too large.") };
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return { ok: false, res: err(415, "Invalid submission.") };
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return { ok: false, res: err(400, "Invalid submission.") };
  }
  const raw = form.get("data");
  if (typeof raw !== "string" || raw.length > 100_000) return { ok: false, res: err(400, "Invalid submission.") };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, res: err(400, "Invalid submission.") };
  }
  const v = validateRegistration(body);
  if (!v.ok) return { ok: false, res: err(422, v.errors) };
  // only the fields the form sends: data, portrait, photo-<gift index>
  for (const key of form.keys()) {
    const m = /^photo-(\d{1,2})$/.exec(key);
    const known = key === "data" || key === "portrait" || (m !== null && Number(m[1]) < v.value.wishlist.length);
    if (!known || form.getAll(key).length !== 1) return { ok: false, res: err(400, "Invalid submission.") };
  }
  // photo paths are only ever set by the server; a client sending one is tampering
  if (v.value.wishlist.some((w) => w.photoPath)) return { ok: false, res: err(400, "Invalid submission.") };
  for (const w of v.value.wishlist) w.photoPath = null;
  return { ok: true, reg: v.value, form };
}

/** The drawing, required for Secret Santa. */
export async function readPortrait(
  form: FormData,
  reg: Registration,
): Promise<{ ok: true; portrait: Uint8Array | null } | { ok: false; res: Response }> {
  if (!reg.secretSanta) return { ok: true, portrait: null };
  const file = form.get("portrait");
  if (!(file instanceof File)) return { ok: false, res: err(422, "The drawing is missing.") };
  if (file.type && file.type !== "image/png") return { ok: false, res: err(422, "The drawing must be a PNG image.") };
  if (file.size > MAX_BODY) return { ok: false, res: err(422, "The drawing file is too large.") };
  const raw = new Uint8Array(await file.arrayBuffer());
  const pv = validatePng(raw);
  if (!pv.ok) return { ok: false, res: err(422, pv.errors) };
  // rebuild with image data only (drops text/metadata chunks; rejects malformed files)
  const portrait = cleanPng(raw);
  if (!portrait) return { ok: false, res: err(422, "The drawing must be a PNG image.") };
  return { ok: true, portrait };
}

/** Optional wishlist photos, sent as "photo-<item index>" JPEG files. */
export async function readPhotos(
  form: FormData,
  reg: Registration,
): Promise<{ ok: true; photos: Photos } | { ok: false; res: Response }> {
  const photos: Photos = new Map();
  for (let i = 0; i < reg.wishlist.length; i++) {
    const file = form.get(`photo-${i}`);
    if (file === null) continue;
    if (!(file instanceof File)) return { ok: false, res: err(422, "A wishlist photo is invalid.") };
    const raw = new Uint8Array(await file.arrayBuffer());
    const v = validateJpeg(raw);
    if (!v.ok) return { ok: false, res: err(422, `Gift ${i + 1}: ${v.errors[0]}`) };
    // strip EXIF (GPS location, camera details), XMP, comments; rejects malformed files
    const bytes = cleanJpeg(raw);
    if (!bytes) return { ok: false, res: err(422, `Gift ${i + 1}: A wishlist photo must be a JPEG image.`) };
    photos.set(i, bytes);
  }
  return { ok: true, photos };
}
