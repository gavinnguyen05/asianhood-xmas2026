import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { cleanJpeg, cleanPng } from "@/lib/images";
import { onlyKeys, validateEventDetails, validatePng, validateRegistration } from "@/lib/validation";

// ---- tiny PNG builder (real, decodable PNG) ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
}
function png(extra: Uint8Array[] = [], w = 16, h = 16) {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const raw = new Uint8Array(h * (1 + w * 4)); // filter byte 0 + transparent pixels
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...extra,
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  return Uint8Array.from(parts.flatMap((p) => [...p]));
}
const text = (s: string) => new TextEncoder().encode(s);
const has = (hay: Uint8Array, needle: string) => Buffer.from(hay).includes(Buffer.from(needle));

describe("drawing uploads (PNG)", () => {
  it("keeps a clean PNG byte-for-byte", () => {
    const p = png();
    expect(validatePng(p).ok).toBe(true);
    expect(cleanPng(p)).toEqual(p);
  });
  it("strips text/metadata chunks", () => {
    const p = png([chunk("tEXt", text("Author\0<script>alert(1)</script>")), chunk("eXIf", text("GPS 37.7,-122.4"))]);
    const c = cleanPng(p)!;
    expect(c).not.toBeNull();
    expect(has(c, "<script>")).toBe(false);
    expect(has(c, "GPS")).toBe(false);
    expect(c.length).toBeLessThan(p.length);
  });
  it("drops anything appended after the image (polyglot files)", () => {
    const p = png();
    const evil = Uint8Array.from([...p, ...text("<html><script>alert(1)</script>")]);
    expect(has(cleanPng(evil)!, "<html>")).toBe(false);
  });
  it("rejects corrupted, truncated and disguised files", () => {
    const p = png();
    const bad = p.slice();
    bad[40] ^= 0xff; // breaks a checksum
    expect(cleanPng(bad)).toBeNull();
    expect(cleanPng(p.slice(0, p.length - 12))).toBeNull(); // no IEND
    expect(cleanPng(text("GIF89a" + "x".repeat(100)))).toBeNull();
    expect(cleanPng(Uint8Array.from([...text("\x89PNG\r\n\x1a\n"), ...text("<svg onload=alert(1)>".repeat(5))]))).toBeNull();
    expect(validatePng(text("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")).ok).toBe(false);
  });
});

describe("wishlist photo uploads (JPEG)", () => {
  const seg = (marker: number, payload: Uint8Array) =>
    Uint8Array.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload]);
  const sof = seg(0xc0, Uint8Array.from([8, 0, 32, 0, 32, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]));
  const jpeg = (...mid: Uint8Array[]) =>
    Uint8Array.from([
      0xff, 0xd8,
      ...seg(0xe0, text("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")),
      ...mid.flatMap((m) => [...m]),
      ...sof,
      ...seg(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])),
      ...new Uint8Array(120).fill(0x55),
      0xff, 0xd9,
    ]);
  it("removes EXIF/GPS, XMP and comments but keeps the image", () => {
    const j = jpeg(seg(0xe1, text("Exif\0\0GPSLatitude 37.77")), seg(0xe1, text("http://ns.adobe.com/xap/1.0/")), seg(0xfe, text("secret comment")));
    const c = cleanJpeg(j)!;
    expect(c).not.toBeNull();
    expect(has(c, "GPS")).toBe(false);
    expect(has(c, "adobe")).toBe(false);
    expect(has(c, "secret")).toBe(false);
    expect(has(c, "JFIF")).toBe(true);
    expect(c[c.length - 2]).toBe(0xff);
    expect(c[c.length - 1]).toBe(0xd9);
  });
  it("drops trailing data and rejects broken files", () => {
    const j = jpeg();
    expect(has(cleanJpeg(Uint8Array.from([...j, ...text("<script>x</script>")]))!, "<script>")).toBe(false);
    expect(cleanJpeg(j.slice(0, 60))).toBeNull();
    expect(cleanJpeg(text("not a jpeg".repeat(20)))).toBeNull();
  });
});

describe("unexpected fields are refused (mass assignment)", () => {
  const ok = {
    idempotencyKey: "0b8f7c1e-3c55-4b0a-9a3e-2f0b6a1f9c11",
    name: "Sam",
    availability: ["2026-12-19"],
    secretSanta: false,
    wishlist: [],
    availabilityNote: null,
    notes: null,
    foodPreference: "none",
    favoriteFood: "Pho",
  };
  it("accepts exactly the form's fields", () => {
    expect(validateRegistration(ok).ok).toBe(true);
  });
  it.each(["id", "isAdmin", "portraitPath", "createdAt", "__proto__", "constructor"])("rejects extra field %s", (k) => {
    // built from JSON text, as a request body is (this makes "__proto__" a real key)
    const body = JSON.parse(JSON.stringify(ok).replace(/^\{/, `{${JSON.stringify(k)}:"x",`));
    expect(Object.keys(body)).toContain(k);
    expect(validateRegistration(body).ok).toBe(false);
  });
  it("rejects extra fields inside wishlist items, and server-only photo paths never come from users", () => {
    const r = validateRegistration({ ...ok, secretSanta: true, wishlist: [{ name: "a", owner: "x" }, { name: "b" }, { name: "c" }] });
    expect(r.ok).toBe(false);
  });
  it("rejects arrays and non-objects", () => {
    expect(onlyKeys([], [])).toBe(false);
    expect(validateRegistration(null).ok).toBe(false);
    expect(validateRegistration([ok]).ok).toBe(false);
    expect(validateEventDetails({ published: true, registrationOpen: true }).ok).toBe(false);
  });
  it("stores names and wishlist text as plain text (React escapes on render)", () => {
    const r = validateRegistration({ ...ok, name: "<img src=x onerror=alert(1)>" });
    expect(r.ok && r.value.name).toBe("<img src=x onerror=alert(1)>");
  });
});
