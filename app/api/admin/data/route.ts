import { logError } from "@/lib/server/log";
import { requireOrganizer, unauthorized } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const who = await requireOrganizer(req);
  if (!who) return unauthorized();
  try {
    const store = await getStore();
    const [settings, participants] = await Promise.all([store.getSettings(), store.listParticipants()]);
    const paths = participants.flatMap((p) => p.wishlist.map((w) => w.photoPath).filter((x): x is string => !!x));
    const photoUrls = await store.photoUrls(paths);
    return Response.json({ email: who.email, settings, participants, photoUrls }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    logError("admin/data", e);
    return Response.json({ error: "Could not load data." }, { status: 500 });
  }
}
