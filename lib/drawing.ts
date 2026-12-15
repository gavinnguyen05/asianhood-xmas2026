// Vector strokes in normalized coordinates (0..1 on a square canvas).
// The same data renders at any pixel size, so drawings survive resize,
// rotation, step navigation and high-DPI screens.

export type Tool = "brush" | "eraser";

export type Stroke = {
  tool: Tool;
  /** Line width as a fraction of the canvas width. */
  size: number;
  /** Flat list [x0, y0, x1, y1, ...], each 0..1. */
  points: number[];
};

export const REFERENCE_WIDTH = 400; // slider values are px at this width
export const MIN_THICKNESS = 1;
export const MAX_THICKNESS = 40;
export const MAX_POINTS_PER_STROKE = 4000;
export const MAX_STROKES = 600;
export const EXPORT_SIZE = 800;

export const round4 = (n: number) => Math.round(n * 10000) / 10000;

export function clamp01(n: number) {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

/** Draws one stroke on a 2D context of `px` × `px` CSS pixels (context already scaled for DPR). */
export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, px: number) {
  const pts = s.points;
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = s.tool === "eraser" ? "destination-out" : "source-over";
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const w = Math.max(0.5, s.size * px);
  ctx.lineWidth = w;

  if (pts.length === 2) {
    ctx.beginPath();
    ctx.arc(pts[0] * px, pts[1] * px, w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0] * px, pts[1] * px);
  // smooth with quadratic curves through midpoints
  for (let i = 2; i < pts.length - 2; i += 2) {
    const x = pts[i] * px;
    const y = pts[i + 1] * px;
    const mx = ((pts[i] + pts[i + 2]) / 2) * px;
    const my = ((pts[i + 1] + pts[i + 3]) / 2) * px;
    ctx.quadraticCurveTo(x, y, mx, my);
  }
  ctx.lineTo(pts[pts.length - 2] * px, pts[pts.length - 1] * px);
  ctx.stroke();
  ctx.restore();
}

export function drawAll(ctx: CanvasRenderingContext2D, strokes: Stroke[], px: number) {
  for (const s of strokes) drawStroke(ctx, s, px);
}

/** True if anything visible is drawn (any brush stroke at all). */
export function hasInk(strokes: Stroke[]) {
  return strokes.some((s) => s.tool === "brush" && s.points.length >= 2);
}

/** Sanitizes strokes loaded from storage. */
export function sanitizeStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) return [];
  const out: Stroke[] = [];
  for (const s of raw.slice(0, MAX_STROKES)) {
    if (!s || typeof s !== "object") continue;
    const t = (s as Stroke).tool;
    const size = Number((s as Stroke).size);
    const pts = (s as Stroke).points;
    if ((t !== "brush" && t !== "eraser") || !Number.isFinite(size) || !Array.isArray(pts)) continue;
    const clean = pts
      .slice(0, MAX_POINTS_PER_STROKE * 2)
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .map(clamp01);
    if (clean.length < 2 || clean.length % 2 !== 0) continue;
    out.push({ tool: t, size: Math.min(MAX_THICKNESS, Math.max(MIN_THICKNESS, size * REFERENCE_WIDTH)) / REFERENCE_WIDTH, points: clean });
  }
  return out;
}

/** Renders the strokes on white and returns a PNG blob. Browser only. */
export async function exportPng(strokes: Stroke[], size = EXPORT_SIZE): Promise<Blob> {
  const layer = document.createElement("canvas");
  layer.width = size;
  layer.height = size;
  const lctx = layer.getContext("2d")!;
  drawAll(lctx, strokes, size);

  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const octx = out.getContext("2d")!;
  octx.fillStyle = "#fff";
  octx.fillRect(0, 0, size, size);
  octx.drawImage(layer, 0, 0);

  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not export the drawing."))), "image/png"),
  );
}
