// Server-side clean-up of uploaded images. Uploads are untrusted: these walk the
// whole file structure, reject anything malformed, and rebuild the file with only
// the parts needed to show the picture (no text chunks, EXIF/GPS, comments, ICC...).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// Everything needed to display the image; all other chunks are dropped.
const PNG_KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

/** Returns a rebuilt PNG with only image chunks, or null if the file is malformed. */
export function cleanPng(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 8 + 25 + 12 || !PNG_SIG.every((b, i) => bytes[i] === b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let i = 8;
  let first = true;
  let sawIdat = false;
  while (i + 12 <= bytes.length) {
    const len = view.getUint32(i);
    const end = i + 12 + len;
    if (len > bytes.length || end > bytes.length) return null;
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (first && (type !== "IHDR" || len !== 13)) return null;
    first = false;
    if (crc32(bytes, i + 4, i + 8 + len) !== view.getUint32(i + 8 + len)) return null;
    // an unknown *critical* chunk (uppercase first letter) means we can't safely keep the image
    const critical = type.charCodeAt(0) < 0x61;
    if (critical && !PNG_KEEP.has(type)) return null;
    if (PNG_KEEP.has(type)) parts.push(bytes.subarray(i, end));
    if (type === "IDAT") sawIdat = true;
    if (type === "IEND") {
      if (!sawIdat || len !== 0) return null;
      return concat(parts); // anything after IEND is discarded
    }
    i = end;
  }
  return null; // no IEND
}

/** Returns the JPEG without APP1–APP15 (EXIF, GPS, XMP, ICC...) and comments, or null if malformed. */
export function cleanJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 128 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  let sawFrame = false;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) return null;
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2 || i + 2 + len > bytes.length) return null;
    const end = i + 2 + len;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) sawFrame = true;
    if (marker === 0xda) {
      // start of scan: compressed data follows up to the end-of-image marker
      if (!sawFrame) return null;
      const eoi = lastEoi(bytes);
      if (eoi < end) return null;
      parts.push(bytes.subarray(i, eoi + 2));
      return concat(parts); // trailing bytes after EOI are discarded
    }
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) parts.push(bytes.subarray(i, end));
    i = end;
  }
  return null;
}

function lastEoi(bytes: Uint8Array): number {
  for (let j = bytes.length - 2; j >= 2; j--) if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) return j;
  return -1;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
