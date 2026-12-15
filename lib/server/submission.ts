import "server-only";
import { validatePng, validateRegistration, type Registration } from "../validation";

export const MAX_BODY = 3 * 1024 * 1024;

export function err(status: number, errors: string[] | string) {
  return Response.json({ errors: Array.isArray(errors) ? errors : [errors] }, { status });
}

/** Reads and validates a registration form post (JSON "data" + optional "portrait" PNG). */
export async function readSubmission(
  req: Request,
): Promise<{ ok: true; reg: Registration; form: FormData } | { ok: false; res: Response }> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) return { ok: false, res: err(413, "The submission is too large.") };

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
  const portrait = new Uint8Array(await file.arrayBuffer());
  const pv = validatePng(portrait);
  if (!pv.ok) return { ok: false, res: err(422, pv.errors) };
  return { ok: true, portrait };
}
