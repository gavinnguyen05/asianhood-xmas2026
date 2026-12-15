import { requireOrganizer, unauthorized } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { validateEventDetails } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Body is one of:
 *   { registrationOpen: boolean }
 *   { event: { finalDate, finalTime, location, instructions, published } }
 */
export async function PATCH(req: Request) {
  const who = await requireOrganizer(req);
  if (!who) return unauthorized();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null) return Response.json({ error: "Invalid request." }, { status: 400 });

  try {
    const store = await getStore();

    if ("registrationOpen" in body) {
      if (typeof body.registrationOpen !== "boolean") return Response.json({ error: "Invalid value." }, { status: 422 });
      return Response.json({ settings: await store.updateSettings({ registrationOpen: body.registrationOpen }) });
    }

    if ("event" in body) {
      const v = validateEventDetails(body.event);
      if (!v.ok) return Response.json({ error: v.errors.join(" ") }, { status: 422 });
      return Response.json({ settings: await store.updateSettings(v.value) });
    }

    return Response.json({ error: "Nothing to update." }, { status: 400 });
  } catch (e) {
    console.error("[admin/settings]", e);
    return Response.json({ error: "Could not save settings." }, { status: 500 });
  }
}
