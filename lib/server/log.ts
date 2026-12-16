import "server-only";

/**
 * Logs an error without the participant data that database errors can carry
 * (Postgres "details" may contain whole rows). Only the error code and message.
 */
export function logError(tag: string, e: unknown): void {
  const o = (e ?? {}) as { code?: unknown; message?: unknown; name?: unknown };
  const code = typeof o.code === "string" ? o.code : "";
  const msg = typeof o.message === "string" ? o.message.slice(0, 200) : String(e).slice(0, 200);
  console.error(`[${tag}]`, code, msg);
}
