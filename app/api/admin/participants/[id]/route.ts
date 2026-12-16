import { logError } from "@/lib/server/log";
import { requireOrganizer, unauthorized } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { cleanText, isUuid, LIMITS, onlyKeys, validateWishlist } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const who = await requireOrganizer(req);
  if (!who) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Not found." }, { status: 404 });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!onlyKeys(raw, ["name", "secretSanta", "wishlist", "availabilityNote", "notes"])) {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const b = raw;
  const errors: string[] = [];
  const name = cleanText(b.name, LIMITS.name, "Name", errors, false);
  if (!name && !errors.length) errors.push("Name is required.");
  if (typeof b.secretSanta !== "boolean") errors.push("Secret Santa must be yes or no.");
  const wishlist = validateWishlist(b.wishlist, errors);
  if (wishlist.some((w) => w.photoPath && !w.photoPath.startsWith(`${id}/`))) errors.push("Wishlist photo is invalid.");
  const availabilityNote = cleanText(b.availabilityNote, LIMITS.availabilityNote, "Schedule note", errors);
  const notes = cleanText(b.notes, LIMITS.notes, "Concerns", errors);
  if (errors.length) return Response.json({ error: errors.join(" ") }, { status: 422 });

  try {
    const store = await getStore();
    const ok = await store.updateParticipant(id, {
      name: name!,
      secretSanta: b.secretSanta as boolean,
      wishlist,
      availabilityNote,
      notes,
    });
    if (!ok) return Response.json({ error: "Not found." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (e) {
    logError("admin/participants PATCH", e);
    return Response.json({ error: "Could not save." }, { status: 500 });
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  const who = await requireOrganizer(req);
  if (!who) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Not found." }, { status: 404 });
  try {
    const store = await getStore();
    const ok = await store.deleteParticipant(id);
    if (!ok) return Response.json({ error: "Not found." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (e) {
    logError("admin/participants DELETE", e);
    return Response.json({ error: "Could not delete." }, { status: 500 });
  }
}
