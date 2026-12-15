import "server-only";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { PORTRAIT_BUCKET, serviceRoleKey, supabaseUrl } from "./env";
import type { ParticipantEdit, ParticipantRecord, Settings, Store } from "./types";
import type { Registration, WishlistItem } from "../validation";

let client: SupabaseClient | null = null;

/** Service-role client. Server code only: never import from a client component. */
export function adminClient(): SupabaseClient {
  if (!client) {
    client = createClient(supabaseUrl(), serviceRoleKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

type SettingsRow = {
  registration_open: boolean;
  final_date: string | null;
  final_time: string | null;
  final_location: string | null;
  final_instructions: string | null;
  published: boolean;
};

function rowToSettings(r: SettingsRow): Settings {
  return {
    registrationOpen: r.registration_open,
    finalDate: r.final_date,
    finalTime: r.final_time,
    location: r.final_location,
    instructions: r.final_instructions,
    published: r.published,
  };
}

function settingsToRow(s: Partial<Settings>): Partial<SettingsRow> {
  const r: Partial<SettingsRow> = {};
  if (s.registrationOpen !== undefined) r.registration_open = s.registrationOpen;
  if (s.finalDate !== undefined) r.final_date = s.finalDate;
  if (s.finalTime !== undefined) r.final_time = s.finalTime;
  if (s.location !== undefined) r.final_location = s.location;
  if (s.instructions !== undefined) r.final_instructions = s.instructions;
  if (s.published !== undefined) r.published = s.published;
  return r;
}

function fail(what: string, error: unknown): never {
  console.error(`[supabase] ${what}`, error);
  throw new Error(`Database error: ${what}`);
}

const SETTINGS_COLS =
  "registration_open, final_date, final_time, final_location, final_instructions, published";

function wishlistJson(items: WishlistItem[]) {
  return items.map((w) => ({ name: w.name, url: w.url, price: w.price }));
}

async function allAvailability() {
  const db = adminClient();
  const out: { participantId: string; date: string }[] = [];
  // page through in case there are more rows than the API's default limit
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await db
      .from("availability")
      .select("participant_id, available_date")
      .order("participant_id")
      .order("available_date")
      .range(from, from + page - 1);
    if (error) fail("list availability", error);
    for (const r of data ?? []) out.push({ participantId: r.participant_id, date: r.available_date });
    if (!data || data.length < page) break;
  }
  return out;
}

export const supabaseStore: Store = {
  async getSettings() {
    const { data, error } = await adminClient().from("event_settings").select(SETTINGS_COLS).eq("id", 1).single();
    if (error) fail("read settings", error);
    return rowToSettings(data as SettingsRow);
  },

  async updateSettings(patch) {
    const { data, error } = await adminClient()
      .from("event_settings")
      .update(settingsToRow(patch))
      .eq("id", 1)
      .select(SETTINGS_COLS)
      .single();
    if (error) fail("update settings", error);
    return rowToSettings(data as SettingsRow);
  },

  async findByIdempotencyKey(key) {
    const { data, error } = await adminClient()
      .from("participants")
      .select("id")
      .eq("idempotency_key", key)
      .maybeSingle();
    if (error) fail("lookup submission", error);
    return data?.id ?? null;
  },

  async register(reg: Registration, portrait: Uint8Array | null) {
    const db = adminClient();
    const id = crypto.randomUUID();
    let path: string | null = null;

    if (portrait) {
      path = `${id}.png`;
      const { error } = await db.storage
        .from(PORTRAIT_BUCKET)
        .upload(path, portrait, { contentType: "image/png", upsert: false });
      if (error) fail("upload portrait", error);
    }

    const { data, error } = await db.rpc("register_participant", {
      p_id: id,
      p_idempotency_key: reg.idempotencyKey,
      p_name: reg.name,
      p_secret_santa: reg.secretSanta,
      p_availability_note: reg.availabilityNote,
      p_notes: reg.notes,
      p_portrait_path: path,
      p_availability: reg.availability,
      p_wishlist: wishlistJson(reg.wishlist),
    });

    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) {
      if (path) await db.storage.from(PORTRAIT_BUCKET).remove([path]);
      fail("save registration", error ?? "no row returned");
    }
    if (!row.out_created && path) {
      // Same submission arrived twice at once; the other one won. Drop our copy.
      await db.storage.from(PORTRAIT_BUCKET).remove([path]);
    }
    return { id: row.out_id as string, created: Boolean(row.out_created) };
  },

  async listParticipants() {
    const db = adminClient();
    const [p, w, a] = await Promise.all([
      db
        .from("participants")
        .select("id, name, secret_santa, availability_note, notes, portrait_path, created_at")
        .order("created_at", { ascending: true }),
      db.from("wishlist_items").select("participant_id, position, name, url, price").order("position"),
      allAvailability(),
    ]);
    if (p.error) fail("list participants", p.error);
    if (w.error) fail("list wishlists", w.error);

    const wish = new Map<string, WishlistItem[]>();
    for (const r of w.data ?? []) {
      const list = wish.get(r.participant_id) ?? [];
      list.push({ name: r.name, url: r.url, price: r.price === null ? null : Number(r.price) });
      wish.set(r.participant_id, list);
    }
    const avail = new Map<string, string[]>();
    for (const r of a) {
      const list = avail.get(r.participantId) ?? [];
      list.push(r.date);
      avail.set(r.participantId, list);
    }
    return (p.data ?? []).map(
      (r): ParticipantRecord => ({
        id: r.id,
        name: r.name,
        secretSanta: r.secret_santa,
        availabilityNote: r.availability_note,
        notes: r.notes,
        hasPortrait: Boolean(r.portrait_path),
        createdAt: r.created_at,
        wishlist: wish.get(r.id) ?? [],
        availability: avail.get(r.id) ?? [],
      }),
    );
  },

  async listNames() {
    const { data, error } = await adminClient()
      .from("participants")
      .select("name")
      .order("created_at", { ascending: true });
    if (error) fail("list names", error);
    return (data ?? []).map((r) => r.name as string);
  },

  async editOwn(id: string, reg: Registration, portrait: Uint8Array | null) {
    const db = adminClient();
    const path = `${id}.png`;
    // Callers check the edit key before this, so we never overwrite someone
    // else's drawing; the RPC checks it again inside the transaction.
    if (reg.secretSanta && portrait) {
      const { error } = await db.storage
        .from(PORTRAIT_BUCKET)
        .upload(path, portrait, { contentType: "image/png", upsert: true });
      if (error) fail("upload portrait", error);
    }
    const { data, error } = await db.rpc("edit_own_registration", {
      p_id: id,
      p_edit_key: reg.idempotencyKey,
      p_name: reg.name,
      p_secret_santa: reg.secretSanta,
      p_availability_note: reg.availabilityNote,
      p_notes: reg.notes,
      p_portrait_path: reg.secretSanta ? path : null,
      p_availability: reg.availability,
      p_wishlist: wishlistJson(reg.wishlist),
    });
    if (error) fail("edit registration", error);
    if (!data) return false;
    if (!reg.secretSanta) {
      const r = await db.storage.from(PORTRAIT_BUCKET).remove([path]);
      if (r.error) console.error("[supabase] remove portrait", r.error);
    }
    return true;
  },

  async updateParticipant(id, edit: ParticipantEdit) {
    const { data, error } = await adminClient().rpc("update_participant", {
      p_id: id,
      p_name: edit.name,
      p_secret_santa: edit.secretSanta,
      p_availability_note: edit.availabilityNote,
      p_notes: edit.notes,
      p_wishlist: wishlistJson(edit.wishlist),
    });
    if (error) fail("update participant", error);
    return Boolean(data);
  },

  async deleteParticipant(id) {
    const db = adminClient();
    const { data, error } = await db.from("participants").delete().eq("id", id).select("portrait_path");
    if (error) fail("delete participant", error);
    if (!data || data.length === 0) return false;
    const path = data[0].portrait_path as string | null;
    if (path) {
      const r = await db.storage.from(PORTRAIT_BUCKET).remove([path]);
      if (r.error) console.error("[supabase] remove portrait", r.error);
    }
    return true;
  },

  async portraitUrl(id) {
    const db = adminClient();
    const { data, error } = await db.from("participants").select("portrait_path").eq("id", id).maybeSingle();
    if (error) fail("read portrait path", error);
    if (!data?.portrait_path) return null;
    const signed = await db.storage.from(PORTRAIT_BUCKET).createSignedUrl(data.portrait_path, 60);
    if (signed.error) fail("sign portrait url", signed.error);
    return signed.data.signedUrl;
  },
};
