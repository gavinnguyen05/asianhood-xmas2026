import { logError } from "@/lib/server/log";
import { rateLimit } from "@/lib/server/guard";
import { getStore } from "@/lib/server/store";
import { err, readPhotos, readPortrait, readSubmission } from "@/lib/server/submission";
import { isUuid } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** A participant editing their own registration, proven by the key their browser kept. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return err(404, "Registration not found.");
  const limited = await rateLimit(req, "edit");
  if (limited) return limited;

  const sub = await readSubmission(req);
  if (!sub.ok) return sub.res;
  const { reg, form } = sub;

  let store;
  let settings;
  try {
    store = await getStore();
    settings = await store.getSettings();
  } catch {
    return err(503, "The server can't reach the database right now. Try again in a bit.");
  }

  try {
    if (!settings.registrationOpen) {
      return err(403, "Registration is closed, so answers can't be changed here. Reach out to Gavin.");
    }
    // Check ownership before touching storage, so a wrong key can't overwrite a drawing.
    const owner = await store.findByIdempotencyKey(reg.idempotencyKey);
    if (owner !== id) {
      return err(404, "We couldn't find your registration from this device. Reach out to Gavin.");
    }
    const p = await readPortrait(form, reg);
    if (!p.ok) return p.res;

    const ph = await readPhotos(form, reg);
    if (!ph.ok) return ph.res;

    const ok = await store.editOwn(id, reg, p.portrait, ph.photos);
    if (!ok) return err(404, "We couldn't find your registration from this device. Reach out to Gavin.");
    return Response.json({ ok: true, id });
  } catch (e) {
    logError("register edit", e);
    return err(500, "Something went wrong saving your changes. Nothing was lost on your side. Try again.");
  }
}
