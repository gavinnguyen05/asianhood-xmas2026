import "server-only";
import { isMockBackend, organizerEmails } from "./env";
import { adminClient } from "./supabaseStore";

export type Organizer = { email: string };

export function isAllowedOrganizer(email: string | null | undefined, allowlist = organizerEmails()): boolean {
  if (!email) return false;
  return allowlist.includes(email.trim().toLowerCase());
}

/**
 * Verifies the organizer's Supabase session from the Authorization header
 * (Bearer <access token>) and checks the email against ORGANIZER_EMAILS.
 * Returns null when not allowed.
 */
export async function requireOrganizer(req: Request): Promise<Organizer | null> {
  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) return null;
  const token = m[1].trim();
  if (token.length > 4096) return null;

  if (isMockBackend()) {
    // dev only: token is "mock:<email>"
    const email = token.startsWith("mock:") ? token.slice(5) : null;
    return isAllowedOrganizer(email) ? { email: email! } : null;
  }

  if (organizerEmails().length === 0) return null; // fail closed
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) return null;
  // the email must be confirmed: an unconfirmed sign-up can't claim an allowlisted address
  if (!data.user.email_confirmed_at) return null;
  if (!isAllowedOrganizer(data.user.email)) return null;
  return { email: data.user.email! };
}

export function unauthorized() {
  return Response.json({ error: "Not signed in as an organizer." }, { status: 401 });
}
