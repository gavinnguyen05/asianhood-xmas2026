import "server-only";
import { logError } from "./log";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_BUCKET, PORTRAIT_BUCKET, serviceRoleKey, supabaseUrl } from "./env";
import type { ParticipantEdit, ParticipantRecord, Photos, Settings, Store } from "./types";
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
  logError(`supabase ${what}`, error);
  throw new Error(`Database error: ${what}`);
}

const SETTINGS_COLS =
  "registration_open, final_date, final_time, final_location, final_instructions, published";

function wishlistJson(items: WishlistItem[]) {
  return items.map((w) => ({ name: w.name, url: w.url, price: w.price, photo_path: w.photoPath ?? null }));
}

/** Uploads each photo under "<id>/<random>.jpg" and records the path on its item. Returns the new paths. */
async function uploadPhotos(id: string, wishlist: WishlistItem[], photos: Photos): Promise<string[]> {
  const bucket = adminClient().storage.from(PHOTO_BUCKET);
  const done: string[] = [];
  for (const [i, bytes] of photos) {
    if (!wishlist[i]) continue;
    const path = `${id}/${crypto.randomUUID()}.jpg`;
    const { error } = await bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (error) {
      if (done.length) await bucket.remove(done);
      fail("upload wishlist photo", error);
    }
    wishlist[i].photoPath = path;
    done.push(path);
  }
  return done;
}

/** Deletes this participant's photos that no wishlist item points to any more. */
async function prunePhotos(id: string, keep: Set<string>) {
  const bucket = adminClient().storage.from(PHOTO_BUCKET);
  const { data, error } = await bucket.list(id, { limit: 100 });
  if (error) {
    logError("supabase list wishlist photos", error);
    return;
  }
  const stale = (data ?? []).map((f) => `${id}/${f.name}`).filter((p) => !keep.has(p));
  if (stale.length) {
    const r = await bucket.remove(stale);
    if (r.error) logError("supabase remove wishlist photos", r.error);
  }
}

const keptPaths = (items: WishlistItem[]) => new Set(items.map((w) => w.photoPath).filter((p): p is string => !!p));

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
  async hit(bucket, limit, windowSeconds) {
    const { data, error } = await adminClient().rpc("rate_limit_hit", {
      p_bucket: bucket,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) fail("rate limit", error);
    return data === true;
  },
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

  async register(reg: Registration, portrait: Uint8Array | null, photos: Photos) {
    const db = adminClient();
    const id = crypto.randomUUID();
    let path: string | null = null;
    const photoPaths = await uploadPhotos(id, reg.wishlist, photos);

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
      p_food_preference: reg.foodPreference,
      p_favorite_food: reg.favoriteFood,
      p_portrait_path: path,
      p_availability: reg.availability,
      p_wishlist: wishlistJson(reg.wishlist),
    });

    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) {
      if (path) await db.storage.from(PORTRAIT_BUCKET).remove([path]);
      if (photoPaths.length) await db.storage.from(PHOTO_BUCKET).remove(photoPaths);
      fail("save registration", error ?? "no row returned");
    }
    if (!row.out_created) {
      // Same submission arrived twice at once; the other one won. Drop our copies.
      if (path) await db.storage.from(PORTRAIT_BUCKET).remove([path]);
      if (photoPaths.length) await db.storage.from(PHOTO_BUCKET).remove(photoPaths);
    }
    return { id: row.out_id as string, created: Boolean(row.out_created) };
  },

  async listParticipants() {
    const db = adminClient();
    const [p, w, a] = await Promise.all([
      db
        .from("participants")
        .select("id, name, secret_santa, availability_note, notes, food_preference, favorite_food, portrait_path, created_at")
        .order("created_at", { ascending: true }),
      db.from("wishlist_items").select("participant_id, position, name, url, price, photo_path").order("position"),
      allAvailability(),
    ]);
    if (p.error) fail("list participants", p.error);
    if (w.error) fail("list wishlists", w.error);

    const wish = new Map<string, WishlistItem[]>();
    for (const r of w.data ?? []) {
      const list = wish.get(r.participant_id) ?? [];
      list.push({ name: r.name, url: r.url, price: r.price === null ? null : Number(r.price), photoPath: r.photo_path ?? null });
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
        foodPreference: r.food_preference ?? null,
        favoriteFood: r.favorite_food ?? null,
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

  async editOwn(id: string, reg: Registration, portrait: Uint8Array | null, photos: Photos) {
    const db = adminClient();
    const path = `${id}.png`;
    // their answers arrive with every photo again, so the new set replaces the old one
    for (const w of reg.wishlist) w.photoPath = null;
    const photoPaths = await uploadPhotos(id, reg.wishlist, photos);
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
      p_food_preference: reg.foodPreference,
      p_favorite_food: reg.favoriteFood,
      p_portrait_path: reg.secretSanta ? path : null,
      p_availability: reg.availability,
      p_wishlist: wishlistJson(reg.wishlist),
    });
    if (error || !data) {
      if (photoPaths.length) await db.storage.from(PHOTO_BUCKET).remove(photoPaths);
      if (error) fail("edit registration", error);
      return false;
    }
    await prunePhotos(id, keptPaths(reg.wishlist));
    if (!reg.secretSanta) {
      const r = await db.storage.from(PORTRAIT_BUCKET).remove([path]);
      if (r.error) logError("supabase remove portrait", r.error);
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
    if (data) await prunePhotos(id, keptPaths(edit.wishlist));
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
      if (r.error) logError("supabase remove portrait", r.error);
    }
    await prunePhotos(id, new Set());
    return true;
  },

  async photoUrls(paths) {
    if (!paths.length) return {};
    const { data, error } = await adminClient().storage.from(PHOTO_BUCKET).createSignedUrls(paths, 15 * 60);
    if (error) fail("sign photo urls", error);
    const out: Record<string, string> = {};
    for (const r of data ?? []) if (r.path && r.signedUrl) out[r.path] = r.signedUrl;
    return out;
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
