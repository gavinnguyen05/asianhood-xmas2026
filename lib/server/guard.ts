import "server-only";
import { createHmac } from "node:crypto";
import { logError } from "./log";
import { getStore } from "./store";

/**
 * Rate limits, counted in the database so they hold across Vercel's serverless
 * instances. Visitors are identified by a keyed hash of their IP address; the
 * IP itself is never stored.
 */
export const RATE_LIMITS = {
  // per visitor
  register: { limit: 30, windowSeconds: 60 * 60 }, // a group on one Wi-Fi shares an IP
  edit: { limit: 30, windowSeconds: 60 * 60 },
  attendees: { limit: 60, windowSeconds: 60 * 60 },
  // everyone together: caps a flood from many addresses
  registerAll: { limit: 120, windowSeconds: 60 * 60 },
} as const;

type Scope = keyof typeof RATE_LIMITS;

export function clientIp(req: Request): string {
  // On Vercel, x-forwarded-for / x-real-ip are set by the platform from the real connection.
  const xff = req.headers.get("x-forwarded-for");
  return (req.headers.get("x-real-ip") ?? xff?.split(",")[0] ?? "unknown").trim().slice(0, 100);
}

function visitorId(req: Request): string {
  const salt = process.env.SUPABASE_SERVICE_ROLE_KEY || "local-dev";
  return createHmac("sha256", salt).update(clientIp(req)).digest("base64url").slice(0, 32);
}

/**
 * Counts this request. Returns a 429 response when over the limit, otherwise null.
 * If the limiter itself is unavailable the request is allowed (and logged), so a
 * database hiccup can't lock everyone out of registering.
 */
export async function rateLimit(req: Request, scope: Scope, global = false): Promise<Response | null> {
  const { limit, windowSeconds } = RATE_LIMITS[scope];
  const bucket = global ? scope : `${scope}:${visitorId(req)}`;
  try {
    const ok = await (await getStore()).hit(bucket, limit, windowSeconds);
    if (ok) return null;
  } catch (e) {
    logError("rate limit unavailable", e);
    return null;
  }
  return Response.json(
    { errors: ["Too many tries. Wait a bit and try again."] },
    { status: 429, headers: { "Retry-After": String(windowSeconds), "Cache-Control": "no-store" } },
  );
}
