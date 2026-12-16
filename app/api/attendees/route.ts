import { logError } from "@/lib/server/log";
import { rateLimit } from "@/lib/server/guard";
import { getStore } from "@/lib/server/store";
import { err } from "@/lib/server/submission";
import { isUuid, onlyKeys } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Who's coming so far: first-come list of names, nothing else. Only for people
 * who have registered (they prove it with their id and the key their browser kept).
 */
export async function POST(req: Request) {
  const limited = await rateLimit(req, "attendees");
  if (limited) return limited;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return err(400, "Invalid request.");
  }
  if (!onlyKeys(body, ["id", "key"]) || !isUuid(body.id) || !isUuid(body.key)) return err(400, "Invalid request.");
  try {
    const store = await getStore();
    const owner = await store.findByIdempotencyKey(body.key as string);
    if (owner !== body.id) return err(404, "Registration not found.");
    return Response.json({ names: await store.listNames() }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    logError("attendees", e);
    return err(503, "Couldn't load the list right now.");
  }
}
