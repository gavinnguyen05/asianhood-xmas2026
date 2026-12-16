import { logError } from "@/lib/server/log";
import { requireOrganizer, unauthorized } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { isUuid } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const who = await requireOrganizer(req);
  if (!who) return unauthorized();
  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Not found." }, { status: 404 });
  try {
    const url = await (await getStore()).portraitUrl(id);
    if (!url) return Response.json({ error: "No drawing." }, { status: 404 });
    return Response.json({ url }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    logError("admin/portrait", e);
    return Response.json({ error: "Could not load the drawing." }, { status: 500 });
  }
}
