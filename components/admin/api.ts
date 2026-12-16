"use client";

import type { ParticipantRecord, Settings } from "@/lib/server/types";

export type AdminData = {
  email: string;
  settings: Settings;
  participants: ParticipantRecord[];
  /** Signed links to wishlist photos (valid about an hour), by storage path. */
  photoUrls: Record<string, string>;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function api<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  let body: Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) throw new ApiError(String(body.error ?? `Request failed (${res.status}).`), res.status, body);
  return body as T;
}
