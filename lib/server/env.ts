import "server-only";

/**
 * The mock backend is for local development without Supabase credentials.
 * It only ever runs under `next dev` (NODE_ENV=development) with MOCK_BACKEND=1.
 */
export function isMockBackend(): boolean {
  return process.env.MOCK_BACKEND === "1" && process.env.NODE_ENV === "development";
}

export function supabaseUrl(): string {
  const v = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!v) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  return v;
}

export function serviceRoleKey(): string {
  const v = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!v) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return v;
}

export function organizerEmails(): string[] {
  return (process.env.ORGANIZER_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export const PORTRAIT_BUCKET = "portraits";
export const PHOTO_BUCKET = "wishlist-photos";
