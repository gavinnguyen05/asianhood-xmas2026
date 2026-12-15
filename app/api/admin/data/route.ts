import { requireOrganizer, unauthorized } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const who = await requireOrganizer(req);
  if (!who) return unauthorized();
  try {
    const store = await getStore();
    const [settings, participants] = await Promise.all([store.getSettings(), store.listParticipants()]);
    return Response.json({ email: who.email, settings, participants }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[admin/data]", e);
    return Response.json({ error: "Could not load data." }, { status: 500 });
  }
}
