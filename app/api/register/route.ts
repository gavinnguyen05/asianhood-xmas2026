import { logError } from "@/lib/server/log";
import { rateLimit } from "@/lib/server/guard";
import { getStore } from "@/lib/server/store";
import { err, readPhotos, readPortrait, readSubmission } from "@/lib/server/submission";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const limited = (await rateLimit(req, "register")) ?? (await rateLimit(req, "registerAll", true));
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
    // A retry of a submission that already went through: report success, do nothing.
    const existing = await store.findByIdempotencyKey(reg.idempotencyKey);
    if (existing) return Response.json({ ok: true, id: existing, duplicate: true });

    if (!settings.registrationOpen) return err(403, "Registration is closed.");

    const p = await readPortrait(form, reg);
    if (!p.ok) return p.res;

    const ph = await readPhotos(form, reg);
    if (!ph.ok) return ph.res;

    const result = await store.register(reg, p.portrait, ph.photos);
    return Response.json({ ok: true, id: result.id, duplicate: !result.created }, { status: result.created ? 201 : 200 });
  } catch (e) {
    logError("register", e);
    return err(500, "Something went wrong saving your registration. Nothing was lost on your side. Try again.");
  }
}
