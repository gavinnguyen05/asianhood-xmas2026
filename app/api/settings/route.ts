import { getPublicSettings } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getPublicSettings();
  if (!s) return Response.json({ error: "Settings are unavailable." }, { status: 503 });
  return Response.json(s, { headers: { "Cache-Control": "no-store" } });
}
