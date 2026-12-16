import "server-only";
// Local development stand-in for Supabase, used only when MOCK_BACKEND=1 under
// `next dev`. Data lives in ./.mock-data (git-ignored). Never used in production.
import fs from "node:fs";
import path from "node:path";
import type { ParticipantRecord, Photos, Settings, Store } from "./types";
import type { WishlistItem } from "../validation";

type Db = {
  settings: Settings;
  participants: (Omit<ParticipantRecord, "hasPortrait"> & { idempotencyKey: string; portraitPath: string | null })[];
};

const dir = path.join(process.cwd(), ".mock-data");
const file = path.join(dir, "db.json");

function load(): Db {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Db;
  } catch {
    return {
      settings: {
        registrationOpen: true,
        finalDate: null,
        finalTime: null,
        location: null,
        instructions: null,
        published: false,
      },
      participants: [],
    };
  }
}

function save(db: Db) {
  fs.mkdirSync(path.join(dir, "portraits"), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(db, null, 2));
}

const delay = () => new Promise((r) => setTimeout(r, 150));

const photoDir = path.join(dir, "photos");

function savePhotos(id: string, wishlist: WishlistItem[], photos: Photos) {
  for (const [i, bytes] of photos) {
    if (!wishlist[i]) continue;
    const rel = `${id}/${crypto.randomUUID()}.jpg`;
    fs.mkdirSync(path.join(photoDir, id), { recursive: true });
    fs.writeFileSync(path.join(photoDir, rel), bytes);
    wishlist[i].photoPath = rel;
  }
}

function prunePhotos(id: string, wishlist: WishlistItem[]) {
  const keep = new Set(wishlist.map((w) => w.photoPath).filter(Boolean));
  let names: string[] = [];
  try {
    names = fs.readdirSync(path.join(photoDir, id));
  } catch {
    return;
  }
  for (const n of names) if (!keep.has(`${id}/${n}`)) fs.rmSync(path.join(photoDir, id, n), { force: true });
}

// dev only: in-memory is fine here (one process); production uses the database
const hits = new Map<string, number>();

export const mockStore: Store = {
  async hit(bucket, limit, windowSeconds) {
    const k = `${bucket}|${Math.floor(Date.now() / 1000 / windowSeconds)}`;
    const n = (hits.get(k) ?? 0) + 1;
    hits.set(k, n);
    return n <= limit;
  },
  async getSettings() {
    return load().settings;
  },
  async updateSettings(patch) {
    const db = load();
    db.settings = { ...db.settings, ...patch };
    save(db);
    return db.settings;
  },
  async findByIdempotencyKey(key) {
    return load().participants.find((p) => p.idempotencyKey === key)?.id ?? null;
  },
  async register(reg, portrait, photos) {
    await delay();
    const db = load();
    const existing = db.participants.find((p) => p.idempotencyKey === reg.idempotencyKey);
    if (existing) return { id: existing.id, created: false };
    const id = crypto.randomUUID();
    savePhotos(id, reg.wishlist, photos);
    let portraitPath: string | null = null;
    if (portrait) {
      portraitPath = `${id}.png`;
      fs.mkdirSync(path.join(dir, "portraits"), { recursive: true });
      fs.writeFileSync(path.join(dir, "portraits", portraitPath), portrait);
    }
    db.participants.push({
      id,
      idempotencyKey: reg.idempotencyKey,
      name: reg.name,
      secretSanta: reg.secretSanta,
      availabilityNote: reg.availabilityNote,
      notes: reg.notes,
      foodPreference: reg.foodPreference,
      favoriteFood: reg.favoriteFood,
      portraitPath,
      createdAt: new Date().toISOString(),
      wishlist: reg.wishlist,
      availability: reg.availability,
    });
    save(db);
    return { id, created: true };
  },
  async listParticipants() {
    return load().participants.map(({ idempotencyKey: _k, portraitPath, ...p }) => ({
      ...p,
      foodPreference: p.foodPreference ?? null,
      favoriteFood: p.favoriteFood ?? null,
      hasPortrait: !!portraitPath,
    }));
  },
  async listNames() {
    return load().participants.map((p) => p.name);
  },
  async editOwn(id, reg, portrait, photos) {
    await delay();
    const db = load();
    const p = db.participants.find((x) => x.id === id && x.idempotencyKey === reg.idempotencyKey);
    if (!p) return false;
    const file = path.join(dir, "portraits", `${id}.png`);
    if (reg.secretSanta && portrait) {
      fs.mkdirSync(path.join(dir, "portraits"), { recursive: true });
      fs.writeFileSync(file, portrait);
      p.portraitPath = `${id}.png`;
    } else if (!reg.secretSanta) {
      fs.rmSync(file, { force: true });
      p.portraitPath = null;
    }
    for (const w of reg.wishlist) w.photoPath = null;
    savePhotos(id, reg.wishlist, photos);
    prunePhotos(id, reg.wishlist);
    Object.assign(p, {
      name: reg.name,
      secretSanta: reg.secretSanta,
      availabilityNote: reg.availabilityNote,
      notes: reg.notes,
      foodPreference: reg.foodPreference,
      favoriteFood: reg.favoriteFood,
      wishlist: reg.wishlist,
      availability: reg.availability,
    });
    save(db);
    return true;
  },
  async updateParticipant(id, edit) {
    const db = load();
    const p = db.participants.find((x) => x.id === id);
    if (!p) return false;
    Object.assign(p, edit);
    prunePhotos(id, edit.wishlist);
    save(db);
    return true;
  },
  async deleteParticipant(id) {
    const db = load();
    const p = db.participants.find((x) => x.id === id);
    if (!p) return false;
    db.participants = db.participants.filter((x) => x.id !== id);
    if (p.portraitPath) fs.rmSync(path.join(dir, "portraits", p.portraitPath), { force: true });
    fs.rmSync(path.join(photoDir, id), { recursive: true, force: true });
    save(db);
    return true;
  },
  async photoUrls(paths) {
    const out: Record<string, string> = {};
    for (const p of paths) {
      try {
        out[p] = `data:image/jpeg;base64,${fs.readFileSync(path.join(photoDir, p)).toString("base64")}`;
      } catch {
        /* missing file */
      }
    }
    return out;
  },
  async portraitUrl(id) {
    const p = load().participants.find((x) => x.id === id);
    if (!p?.portraitPath) return null;
    const bytes = fs.readFileSync(path.join(dir, "portraits", p.portraitPath));
    return `data:image/png;base64,${bytes.toString("base64")}`;
  },
};
