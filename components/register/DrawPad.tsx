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
    cctx.clearRect(0, 0, px, px);
    drawAll(cctx, strokesRef.current, px);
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
    if (current.current) drawStroke(ctx, current.current.stroke, canvas.width);
  }, []);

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

  const toNorm = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [round4(clamp01((e.clientX - r.left) / r.width)), round4(clamp01((e.clientY - r.top) / r.height))];
  };

  const schedule = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      paint();
    });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (current.current || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (strokesRef.current.length >= MAX_STROKES) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setConfirmClear(false);
    current.current = {
      id: e.pointerId,
      stroke: { tool, size: thickness / REFERENCE_WIDTH, points: toNorm(e) },
    };
    schedule();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
        />
      </div>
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
