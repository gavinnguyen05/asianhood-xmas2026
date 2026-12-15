import "server-only";
import type { EventDetails, Registration, WishlistItem } from "../validation";

export type Settings = EventDetails & {
  registrationOpen: boolean;
};

export type ParticipantRecord = {
  id: string;
  name: string;
  secretSanta: boolean;
  availabilityNote: string | null;
  notes: string | null;
  hasPortrait: boolean;
  createdAt: string;
  wishlist: WishlistItem[];
  availability: string[]; // dates (YYYY-MM-DD) they are free
};

export type ParticipantEdit = {
  name: string;
  secretSanta: boolean;
  availabilityNote: string | null;
  notes: string | null;
  wishlist: WishlistItem[];
};

export interface Store {
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  findByIdempotencyKey(key: string): Promise<string | null>;
  /** Uploads the portrait (if any) and inserts everything. Returns the participant id. */
  register(reg: Registration, portrait: Uint8Array | null): Promise<{ id: string; created: boolean }>;
  listParticipants(): Promise<ParticipantRecord[]>;
  /** First-come order. Shown to people who have registered. */
  listNames(): Promise<string[]>;
  /**
   * A participant editing their own registration. reg.idempotencyKey is the
   * edit key and must match the one they registered with. Replaces everything,
   * including the portrait (removed when they leave the Secret Santa).
   */
  editOwn(id: string, reg: Registration, portrait: Uint8Array | null): Promise<boolean>;
  updateParticipant(id: string, edit: ParticipantEdit): Promise<boolean>;
  deleteParticipant(id: string): Promise<boolean>;
  /** Short-lived URL for showing one portrait to the organizer. */
  portraitUrl(id: string): Promise<string | null>;
}
