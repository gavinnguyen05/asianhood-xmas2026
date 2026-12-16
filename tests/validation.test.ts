import { describe, expect, it } from "vitest";
import {
  normalizeUrl,
  parsePrice,
  validateEventDetails,
  LIMITS,
  validateJpeg,
  validatePng,
  validateRegistration,
  validateWishlist,
} from "@/lib/validation";

const base = {
  idempotencyKey: "0b8f7c1e-3c55-4b0a-9a3e-2f0b6a1f9c11",
  name: "  Sam  ",
  availability: ["2026-12-19", "2026-12-19", "2026-12-20"],
  secretSanta: true,
  wishlist: [{ name: "Socks", url: "example.com/socks", price: "12.5" }, { name: "Mug" }, { name: "Book", price: 10 }],
  availabilityNote: "",
  notes: null,
  foodPreference: "potluck",
  favoriteFood: "Pho",
};

describe("urls", () => {
  it("accepts http(s) and bare domains", () => {
    expect(normalizeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(normalizeUrl("http://example.com")).toBe("http://example.com/");
    expect(normalizeUrl("example.com/x")).toBe("https://example.com/x");
  });
  it("rejects dangerous or odd schemes", () => {
    for (const u of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "data:text/html,<b>x</b>",
      "vbscript:x",
      "file:///etc/passwd",
      "ftp://example.com",
      "mailto:a@b.co",
      "https://user:pw@example.com",
      "localhost",
      "",
    ]) {
      expect(normalizeUrl(u), u).toBeNull();
    }
  });
});

describe("prices", () => {
  it("parses", () => {
    expect(parsePrice("12")).toBe(12);
    expect(parsePrice("$12.50")).toBe(12.5);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice(null)).toBeNull();
    expect(parsePrice(7)).toBe(7);
  });
  it("rejects bad values", () => {
    expect(parsePrice("-1")).toBeUndefined();
    expect(parsePrice("1.234")).toBeUndefined();
    expect(parsePrice("abc")).toBeUndefined();
    expect(parsePrice("99999")).toBeUndefined();
    expect(parsePrice({})).toBeUndefined();
  });
});

describe("registration", () => {
  it("accepts and normalizes a full registration", () => {
    const r = validateRegistration(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.name).toBe("Sam");
    expect(r.value.availability).toEqual(["2026-12-19", "2026-12-20"]);
    expect(r.value.wishlist[0]).toEqual({ name: "Socks", url: "https://example.com/socks", price: 12.5, photoPath: null });
    expect(r.value.wishlist).toHaveLength(3);
    expect(r.value.availabilityNote).toBeNull();
  });
  it("requires a name", () => {
    const r = validateRegistration({ ...base, name: "   " });
    expect(r.ok).toBe(false);
  });
  it("requires an idempotency key", () => {
    expect(validateRegistration({ ...base, idempotencyKey: "nope" }).ok).toBe(false);
  });
  it("rejects holidays and days outside the range", () => {
    expect(validateRegistration({ ...base, availability: ["2026-12-25"] }).ok).toBe(false);
    expect(validateRegistration({ ...base, availability: ["2026-12-31"] }).ok).toBe(false);
    expect(validateRegistration({ ...base, availability: ["2027-01-01"] }).ok).toBe(false);
    expect(validateRegistration({ ...base, availability: ["2027-01-04"] }).ok).toBe(false);
    expect(validateRegistration({ ...base, availability: ["2026-12-19T18:00"] }).ok).toBe(false);
    expect(validateRegistration({ ...base, availability: [42] }).ok).toBe(false);
  });
  it("rejects javascript: wishlist links", () => {
    const r = validateRegistration({ ...base, wishlist: [{ name: "x", url: "javascript:alert(1)" }] });
    expect(r.ok).toBe(false);
  });
  it("allows up to 50 wishlist items", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `i${i}` }));
    expect(validateRegistration({ ...base, wishlist: list(50) }).ok).toBe(true);
    expect(validateRegistration({ ...base, wishlist: list(51) }).ok).toBe(false);
  });
  it("needs at least 3 wishlist items in the Secret Santa", () => {
    expect(validateRegistration({ ...base, wishlist: [] }).ok).toBe(false);
    expect(validateRegistration({ ...base, wishlist: base.wishlist.slice(0, 2) }).ok).toBe(false);
    expect(validateRegistration({ ...base, secretSanta: false, wishlist: [] }).ok).toBe(true);
  });
  it("enforces lengths", () => {
    expect(validateRegistration({ ...base, name: "x".repeat(81) }).ok).toBe(false);
    expect(validateRegistration({ ...base, notes: "x".repeat(1001) }).ok).toBe(false);
  });
  it("drops wishlist data when opting out of Secret Santa", () => {
    const r = validateRegistration({ ...base, secretSanta: false });
    expect(r.ok && r.value.wishlist).toEqual([]);
  });
  it("requires a Secret Santa answer", () => {
    expect(validateRegistration({ ...base, secretSanta: "yes" }).ok).toBe(false);
  });
});

function png(w: number, h: number, extra = 0) {
  const b = new Uint8Array(33 + extra);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return b;
}

describe("png", () => {
  it("accepts a PNG header", () => {
    expect(validatePng(png(800, 800)).ok).toBe(true);
  });
  it("rejects non-PNG, huge or tiny images", () => {
    expect(validatePng(new TextEncoder().encode("GIF89a.................................")).ok).toBe(false);
    expect(validatePng(png(5000, 800)).ok).toBe(false);
    expect(validatePng(png(4, 4)).ok).toBe(false);
    expect(validatePng(png(800, 800, 2 * 1024 * 1024)).ok).toBe(false);
    expect(validatePng(new Uint8Array()).ok).toBe(false);
  });
});

describe("settings", () => {
  it("requires a date to publish", () => {
    expect(validateEventDetails({ published: true }).ok).toBe(false);
    expect(validateEventDetails({ finalDate: "2026-12-27", location: "Ann's", published: true }).ok).toBe(true);
    expect(validateEventDetails({ finalDate: "nope", published: false }).ok).toBe(false);
  });
});

describe("food preference", () => {
  it("is required and must be one of the options", () => {
    expect(validateRegistration({ ...base, foodPreference: undefined }).ok).toBe(false);
    expect(validateRegistration({ ...base, foodPreference: "pizza" }).ok).toBe(false);
    expect(validateRegistration({ ...base, foodPreference: "__proto__" }).ok).toBe(false);
    for (const f of ["potluck", "eat_out", "none"]) {
      const r = validateRegistration({ ...base, foodPreference: f });
      expect(r.ok && r.value.foodPreference).toBe(f);
    }
  });
});

describe("wishlist photos", () => {
  const jpeg = (w: number, h: number) => {
    const b = new Uint8Array(200);
    b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]); // SOI + APP0 (16 bytes)
    const sof = 2 + 2 + 16;
    b.set([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255], sof);
    return b;
  };
  it("accepts a JPEG and reads its size", () => {
    const r = validateJpeg(jpeg(800, 600));
    expect(r.ok && r.value).toEqual({ width: 800, height: 600 });
  });
  it("rejects non-JPEGs, odd sizes and big files", () => {
    expect(validateJpeg(new Uint8Array(200)).ok).toBe(false);
    expect(validateJpeg(jpeg(5000, 600)).ok).toBe(false);
    expect(validateJpeg(new Uint8Array(LIMITS.photoBytes + 1)).ok).toBe(false);
  });
  it("only keeps well-formed photo paths, and never from registrations", () => {
    const errs: string[] = [];
    const ok = "0b8f7c1e-3c55-4b0a-9a3e-2f0b6a1f9c11/1b8f7c1e-3c55-4b0a-9a3e-2f0b6a1f9c11.jpg";
    expect(validateWishlist([{ name: "A", photoPath: ok }], errs)[0].photoPath).toBe(ok);
    validateWishlist([{ name: "A", photoPath: "../other/x.jpg" }], errs);
    expect(errs.length).toBe(1);
  });
});

describe("favorite food", () => {
  it("is required and trimmed", () => {
    expect(validateRegistration({ ...base, favoriteFood: "" }).ok).toBe(false);
    expect(validateRegistration({ ...base, favoriteFood: "   " }).ok).toBe(false);
    expect(validateRegistration({ ...base, favoriteFood: "x".repeat(121) }).ok).toBe(false);
    const r = validateRegistration({ ...base, favoriteFood: "  Pho  " });
    expect(r.ok && r.value.favoriteFood).toBe("Pho");
  });
});
