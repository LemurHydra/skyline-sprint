/** Shared perspective helpers for the pseudo-3D rail world. */

export const Z_FOCAL = 8;

export interface View {
  w: number;
  h: number;
  cx: number;
  horizonY: number;
  baseDepth: number;
  playerGroundY: number;
  laneSpan: number;
  unitY: number;
  focal: number;
  portrait: boolean;
  compact: boolean;
}

export interface Projected {
  x: number;
  y: number;
  s: number;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function computeView(w: number, h: number): View {
  const portrait = h > w * 1.05;
  const horizonY = h * (portrait ? 0.34 : 0.33);
  const playerGroundY = h * 0.9;
  const laneSpan = Math.min(w * 0.285, h * 0.205, 242);
  const unitY = laneSpan * 1.08;
  return {
    w,
    h,
    cx: w / 2,
    horizonY,
    baseDepth: playerGroundY - horizonY,
    playerGroundY,
    laneSpan,
    unitY,
    focal: Z_FOCAL,
    portrait,
    compact: w < 620 || h < 560,
  };
}

/** Depth scale. z is the distance ahead of the runner (negative = passed). */
export function scaleAt(view: View, z: number): number {
  return view.focal / (view.focal + Math.max(z, -1.68));
}

/**
 * Project a world point. xLane is in track units (-1, 0, 1), yWorld is height
 * above the rails in track units, z is distance ahead of the runner.
 */
export function project(
  view: View,
  xLane: number,
  yWorld: number,
  z: number,
  camX = 0,
): Projected {
  const s = scaleAt(view, z);
  return {
    x: view.cx + (xLane - camX) * view.laneSpan * s,
    y: view.horizonY + view.baseDepth * s - yWorld * view.unitY * s,
    s,
  };
}

// ------------------------------------------------------------------ colour

function channel(hex: string, i: number): number {
  return parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
}

export function mix(a: string, b: string, t: number): string {
  const k = clamp(t, 0, 1);
  const r = Math.round(channel(a, 0) + (channel(b, 0) - channel(a, 0)) * k);
  const g = Math.round(channel(a, 1) + (channel(b, 1) - channel(a, 1)) * k);
  const bl = Math.round(channel(a, 2) + (channel(b, 2) - channel(a, 2)) * k);
  return `rgb(${r},${g},${bl})`;
}

export function rgba(hex: string, alpha: number): string {
  const a = clamp(alpha, 0, 1);
  return `rgba(${channel(hex, 0)},${channel(hex, 1)},${channel(hex, 2)},${a})`;
}

// ------------------------------------------------------------------ canvas helpers

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function traceQuad(
  ctx: CanvasRenderingContext2D,
  a: Projected,
  b: Projected,
  c: Projected,
  d: Projected,
): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
}

export function fillCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string | CanvasGradient | CanvasPattern,
): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function capsule(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
