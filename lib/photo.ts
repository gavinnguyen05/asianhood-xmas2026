// Browser-only: turn whatever photo the user picks (JPEG, PNG, HEIC on iPhone...)
// into a small JPEG so it fits in the saved draft and uploads quickly.
import { MAX_PHOTO_DATA_URL } from "./draft";

const MAX_SIDE = 640;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable"));
    };
    img.src = url;
  });
}

/** Returns a JPEG data URL, or throws with a message to show the user. */
export async function shrinkPhoto(file: File): Promise<string> {
  if (file.size > 30 * 1024 * 1024) throw new Error("That photo is too big. Try a smaller one.");
  let img: HTMLImageElement;
  try {
    img = await loadImage(file);
  } catch {
    throw new Error("Couldn't open that photo. Try a JPG or PNG.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // transparent PNGs get a white background
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  for (const q of [0.75, 0.6, 0.45, 0.3]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= MAX_PHOTO_DATA_URL) return url;
  }
  throw new Error("That photo is too detailed to fit. Try another one.");
}

export function dataUrlToBlob(url: string): Blob {
  const [head, b64] = url.split(",");
  const type = head.slice(5, head.indexOf(";"));
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
