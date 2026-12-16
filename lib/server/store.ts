import "server-only";
import { logError } from "./log";
import { backendDisabled, isMockBackend } from "./env";
import type { Settings, Store } from "./types";
import { supabaseStore } from "./supabaseStore";

export async function getStore(): Promise<Store> {
  if (backendDisabled()) throw new Error("Backend disabled on preview deployments");
  if (isMockBackend()) {
    const { mockStore } = await import("./mockStore");
    return mockStore;
  }
  return supabaseStore;
}

/** Only the fields the public pages may see. */
export type PublicSettings = {
  registrationOpen: boolean;
  event: { date: string | null; time: string | null; location: string | null; instructions: string | null } | null;
};

export function toPublic(s: Settings): PublicSettings {
  return {
    registrationOpen: s.registrationOpen,
    event: s.published
      ? { date: s.finalDate, time: s.finalTime, location: s.location, instructions: s.instructions }
      : null,
  };
}

export async function getPublicSettings(): Promise<PublicSettings | null> {
  try {
    const store = await getStore();
    return toPublic(await store.getSettings());
  } catch (e) {
    logError("settings", e);
    return null;
  }
}
