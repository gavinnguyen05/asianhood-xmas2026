"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clamp01,
  drawAll,
  drawStroke,
  MAX_POINTS_PER_STROKE,
  MAX_STROKES,
  MAX_THICKNESS,
  MIN_THICKNESS,
  REFERENCE_WIDTH,
  round4,
  Stroke,
  Tool,
} from "@/lib/drawing";

type Props = {
  strokes: Stroke[];
  onChange: (s: Stroke[]) => void;
};

/** Zoomed view: scale s (1 = whole canvas) and the top-left corner (x, y) of the visible window, in 0..1 units. */
type View = { s: number; x: number; y: number };
const MAX_ZOOM = 4;

function clampView(v: View): View {
  const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
  const max = 1 - 1 / s;
  return { s, x: Math.min(max, Math.max(0, v.x)), y: Math.min(max, Math.max(0, v.y)) };
}

export default function DrawPad({ strokes, onChange }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cacheRef = useRef<HTMLCanvasElement | null>(null); // committed strokes, device pixels
  const sizeRef = useRef({ css: 0, dpr: 1 });
  const current = useRef<{ id: number; stroke: Stroke } | null>(null);
  const frame = useRef(0);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const [tool, setTool] = useState<Tool>("brush");
  const [thickness, setThickness] = useState(6);
  const [cssWidth, setCssWidth] = useState(REFERENCE_WIDTH);
  const [confirmClear, setConfirmClear] = useState(false);
  const [touch, setTouch] = useState(false);
  const [zoom, setZoom] = useState(1);
  const viewRef = useRef<View>({ s: 1, x: 0, y: 0 });
  // touch fingers currently down, for pinch-zoom (two fingers zoom and move, one draws)
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; s0: number; cx: number; cy: number } | null>(null);
  const ignoreUntilLifted = useRef(false);

  useEffect(() => {
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);

  /** Re-render committed strokes into the cache, then paint. */
  const rebuild = useCallback(() => {
    const { css, dpr } = sizeRef.current;
    if (!css) return;
    const px = Math.round(css * dpr);
    let cache = cacheRef.current;
    if (!cache) cache = cacheRef.current = document.createElement("canvas");
    cache.width = px;
    cache.height = px;
    const cctx = cache.getContext("2d")!;
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    cctx.clearRect(0, 0, px, px);
    applyView(cctx, px);
    drawAll(cctx, strokesRef.current, px);
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Draw cache + in-progress stroke onto the visible canvas. */
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const cache = cacheRef.current;
    if (!canvas || !cache) return;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cache, 0, 0);
    if (current.current) {
      applyView(ctx, canvas.width);
      drawStroke(ctx, current.current.stroke, canvas.width);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }, []);

  /** Draw in 0..1 canvas units through the current zoom (strokes stay sharp, not stretched pixels). */
  function applyView(ctx: CanvasRenderingContext2D, px: number) {
    const v = viewRef.current;
    ctx.setTransform(v.s, 0, 0, v.s, -v.x * v.s * px, -v.y * v.s * px);
  }

  const setView = (v: View) => {
    viewRef.current = clampView(v);
    setZoom(viewRef.current.s);
    rebuild();
  };

  /** Zoom by a factor around a point given as a fraction of the visible canvas (default: centre). */
  const zoomBy = (factor: number, fx = 0.5, fy = 0.5) => {
    const v = viewRef.current;
    const s = Math.min(MAX_ZOOM, Math.max(1, v.s * factor));
    // keep the content under (fx, fy) in place
    const cx = v.x + fx / v.s;
    const cy = v.y + fy / v.s;
    setView({ s, x: cx - fx / s, y: cy - fy / s });
  };

  // Size the canvas to its box at device resolution; redraw on resize/rotation.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const css = wrap.clientWidth;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      sizeRef.current = { css, dpr };
      canvas.width = Math.round(css * dpr);
      canvas.height = Math.round(css * dpr);
      setCssWidth(css);
      rebuild();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [rebuild]);

  // Committed strokes changed (undo, clear, new stroke, restore): rebuild.
  useEffect(() => {
    rebuild();
  }, [strokes, rebuild]);

  /** Screen position -> fraction of the visible canvas box. */
  const toFrac = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  /** Screen position -> drawing coordinates (0..1 of the whole picture), accounting for zoom. */
  const toNorm = (e: { clientX: number; clientY: number }) => {
    const [fx, fy] = toFrac(e);
    const v = viewRef.current;
    return [round4(clamp01(v.x + fx / v.s)), round4(clamp01(v.y + fy / v.s))];
  };

  const startPinch = () => {
    const [a, b] = [...fingers.current.values()];
    const v = viewRef.current;
    const [fx, fy] = toFrac({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
    pinch.current = {
      d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      s0: v.s,
      // the picture point under the fingers' midpoint stays under it
      cx: v.x + fx / v.s,
      cy: v.y + fy / v.s,
    };
  };

  const schedule = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      paint();
    });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      if (e.isPrimary) {
        // First finger of a new touch: no other fingers are down, whatever we
        // remembered (a finger whose lift we never heard about) is stale.
        fingers.current.clear();
        pinch.current = null;
        ignoreUntilLifted.current = false;
      }
      try {
        // keep hearing about this finger even if it slides off the canvas
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* already gone */
      }
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.current.size >= 2) {
        // second finger: this is a pinch, not a stroke. Drop the stroke the first finger started.
        e.preventDefault();
        current.current = null;
        ignoreUntilLifted.current = true;
        startPinch();
        schedule();
        return;
      }
      if (ignoreUntilLifted.current) return;
    }
    if (current.current || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (strokesRef.current.length >= MAX_STROKES) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone; the stroke still ends on pointerup */
    }
    setConfirmClear(false);
    current.current = {
      id: e.pointerId,
      stroke: { tool, size: thickness / REFERENCE_WIDTH, points: toNorm(e) },
    };
    schedule();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch" && fingers.current.has(e.pointerId)) {
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = pinch.current;
      if (p && fingers.current.size >= 2) {
        const [a, b] = [...fingers.current.values()];
        const s = Math.min(MAX_ZOOM, Math.max(1, (p.s0 * Math.hypot(a.x - b.x, a.y - b.y)) / p.d0));
        const [fx, fy] = toFrac({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        setView({ s, x: p.cx - fx / s, y: p.cy - fy / s });
        return;
      }
    }
    const cur = current.current;
    if (!cur || cur.id !== e.pointerId) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const pts = cur.stroke.points;
    for (const ev of events.length ? events : [e.nativeEvent]) {
      if (pts.length >= MAX_POINTS_PER_STROKE * 2) break;
      const [x, y] = toNorm(ev);
      const lx = pts[pts.length - 2];
      const ly = pts[pts.length - 1];
      if (Math.abs(x - lx) + Math.abs(y - ly) < 0.0015) continue; // skip jitter
      pts.push(x, y);
    }
    schedule();
  };

  const end = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      fingers.current.delete(e.pointerId);
      if (fingers.current.size < 2) pinch.current = null;
      if (fingers.current.size === 0) ignoreUntilLifted.current = false;
    }
    const cur = current.current;
    if (!cur || cur.id !== e.pointerId) return;
    current.current = null;
    onChange([...strokesRef.current, cur.stroke]);
  };

  const undo = () => {
    setConfirmClear(false);
    if (strokes.length) onChange(strokes.slice(0, -1));
  };

  const clear = () => {
    if (!strokes.length) return;
    setConfirmClear(true);
  };

  const preview = Math.min(28, Math.max(2, (thickness * cssWidth) / REFERENCE_WIDTH));

  const toolName = tool === "brush" ? "Brush" : "Eraser";

  return (
    <div className="paint">
      {confirmClear ? (
        <div className="paint-tools paint-confirm" role="alertdialog" aria-label="Clear the drawing?">
          <span>Clear the drawing?</span>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-small btn-danger"
              onClick={() => {
                setConfirmClear(false);
                onChange([]);
              }}
            >
              Clear it
            </button>
            <button type="button" className="btn btn-small" onClick={() => setConfirmClear(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="paint-tools" role="toolbar" aria-label="Drawing tools">
          <button type="button" className="paint-tool" aria-pressed={tool === "brush"} onClick={() => setTool("brush")}>
            <BrushIcon />
            <span>Brush</span>
          </button>
          <button type="button" className="paint-tool" aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")}>
            <EraserIcon />
            <span>Eraser</span>
          </button>
          <button type="button" className="paint-tool" onClick={undo} disabled={!strokes.length}>
            <UndoIcon />
            <span>Undo</span>
          </button>
          <span className="paint-divider" aria-hidden="true" />
          <button type="button" className="paint-tool" onClick={clear} disabled={!strokes.length}>
            <TrashIcon />
            <span>Clear</span>
          </button>
        </div>
      )}

      <div className="paint-size">
        <label htmlFor="thickness">{toolName} size</label>
        <div className="paint-slider">
          <span className="dot dot-small" aria-hidden="true" />
          <input
            id="thickness"
            type="range"
            min={MIN_THICKNESS}
            max={MAX_THICKNESS}
            value={thickness}
            onChange={(e) => setThickness(Number(e.target.value))}
            aria-valuetext={`${thickness} px`}
          />
          <span className="dot dot-big" aria-hidden="true" />
        </div>
        <span className="paint-divider" aria-hidden="true" />
        <div className={`paint-preview${tool === "eraser" ? " eraser" : ""}`} aria-hidden="true">
          <span className="paint-preview-box">
            <span style={{ width: preview, height: preview }} />
          </span>
          <span>{thickness} px</span>
        </div>
      </div>

      <div className="canvas-wrap" ref={wrapRef}>
        {touch ? (
          <div className="zoom-controls">
            <button type="button" className="zoom-btn" onClick={() => zoomBy(1 / 1.5)} disabled={zoom <= 1} aria-label="Zoom out">
              −
            </button>
            {zoom > 1 ? (
              <button type="button" className="zoom-btn zoom-reset" onClick={() => setView({ s: 1, x: 0, y: 0 })}>
                {Math.round(zoom * 10) / 10}x
              </button>
            ) : null}
            <button type="button" className="zoom-btn" onClick={() => zoomBy(1.5)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in">
              +
            </button>
          </div>
        ) : null}
        <canvas
          ref={canvasRef}
          aria-label="Drawing canvas"
          role="img"
          style={{ cursor: tool === "eraser" ? "cell" : "crosshair" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>
      {touch ? <p className="paint-hint">Pinch with two fingers to zoom and move around.</p> : null}
    </div>
  );
}

const iconProps = {
  width: 26,
  height: 26,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function BrushIcon() {
  return (
    <svg {...iconProps}>
      <path d="M20.5 3.5c-3 1.6-7.6 6-9.4 8.6l1.3 1.3c2.6-1.8 7-6.4 8.6-9.4z" />
      <path d="M11.1 12.1c-1.8-.2-3.3 1-3.6 2.7-.3 1.7-1.2 2.9-3 3.4 2 1.6 6 1.4 7.5-.6.9-1.2.9-2.8 0-3.9" />
    </svg>
  );
}

function EraserIcon() {
  return (
    <svg {...iconProps}>
      <path d="M14.5 4.5l5 5-9 9H6.5l-3-3z" />
      <path d="M9 10l5 5" />
      <path d="M10.5 18.5H20" />
    </svg>
  );
}

function UndoIcon() {
  return (
    <svg {...iconProps}>
      <path d="M9 7L4.5 11 9 15" />
      <path d="M4.5 11h10a5 5 0 010 10H12" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 6.5h16" />
      <path d="M9.5 6.5V4h5v2.5" />
      <path d="M6 6.5l1 14h10l1-14" />
      <path d="M10 10.5v6.5M14 10.5v6.5" />
    </svg>
  );
}
