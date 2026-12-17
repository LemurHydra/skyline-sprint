import {
  HIT_Z,
  TRAIN_H,
  mulberry32,
  type Obstacle,
  type Pickup,
  type PowerType,
  type RunnerEngine,
} from './engine';
import type { FxSystem } from './fx';
import {
  capsule,
  clamp,
  fillCircle,
  mix,
  project,
  rgba,
  roundRectPath,
  scaleAt,
  traceQuad,
  type Projected,
  type View,
} from './view';

// ------------------------------------------------------------------ themes

interface TrainTheme {
  base: string;
  light: string;
  dark: string;
  side: string;
  stripe: string;
  sign: string;
}

const TRAIN_THEMES: TrainTheme[] = [
  { base: '#1FA9A0', light: '#52DFD1', dark: '#0D6D72', side: '#157F84', stripe: '#FFF0C9', sign: 'A1' },
  { base: '#E8574F', light: '#FF8D72', dark: '#982D3D', side: '#BF3F44', stripe: '#FFE3A8', sign: 'E2' },
  { base: '#E7A627', light: '#FFD35E', dark: '#9E6812', side: '#BF811C', stripe: '#23254E', sign: 'S3' },
  { base: '#7B63E8', light: '#A896FF', dark: '#44339B', side: '#604BC2', stripe: '#FFD8A8', sign: 'V4' },
];

const PANEL_COLORS = ['#FF6B5D', '#2EC4B6', '#FFBF47', '#7C5CFF', '#FF5DA2', '#3A8DDE'];

const POWER_META: Record<PowerType, { color: string; dark: string }> = {
  shield: { color: '#35B8FF', dark: '#0C4F8A' },
  magnet: { color: '#FF5E6C', dark: '#8C2033' },
  double: { color: '#B27CFF', dark: '#4C2A96' },
};

// ------------------------------------------------------------------ generated scenery

interface Building {
  x: number;
  w: number;
  h: number;
  rows: number;
  cols: number;
  bits: number;
  antenna: boolean;
  water: boolean;
}

interface BuildingLayer {
  buildings: Building[];
  parallax: number;
  day: string;
  night: string;
  win: number;
}

function makeBuildings(seed: number, count: number, minH: number, maxH: number): Building[] {
  const r = mulberry32(seed);
  const out: Building[] = [];
  const step = 1.15 / count;
  let x = -0.07;
  let guard = 0;
  while (x < 1.06 && guard < count + 14) {
    guard++;
    const w = step * (0.72 + r() * 0.9);
    const h = minH + (maxH - minH) * Math.pow(r(), 1.25);
    const cols = 2 + Math.floor(r() * 5);
    const rows = 2 + Math.floor(r() * 4);
    let bits = 0;
    for (let i = 0; i < Math.min(30, rows * cols); i++) if (r() < 0.4) bits |= 1 << i;
    out.push({
      x,
      w,
      h,
      rows: Math.min(rows, Math.floor(30 / cols)),
      cols,
      bits,
      antenna: r() < 0.24,
      water: r() < 0.14,
    });
    x += w + step * 0.12 * r();
  }
  return out;
}

const LAYERS: BuildingLayer[] = [
  { buildings: makeBuildings(11, 32, 0.08, 0.22), parallax: 0.03, day: '#6B4B8E', night: '#161A40', win: 0.36 },
  { buildings: makeBuildings(23, 25, 0.13, 0.34), parallax: 0.06, day: '#463478', night: '#0F1434', win: 0.56 },
  { buildings: makeBuildings(37, 19, 0.08, 0.27), parallax: 0.1, day: '#2B2259', night: '#080C22', win: 0.78 },
];

const STARS = (() => {
  const r = mulberry32(77);
  return Array.from({ length: 78 }, () => ({
    x: r(),
    y: r() * 0.82,
    rad: 0.7 + r() * 1.5,
    ph: r() * Math.PI * 2,
    sp: 0.4 + r() * 1.6,
  }));
})();

const CLOUDS = [
  { x: 0.06, y: 0.34, s: 0.3, t: 0.055, sp: 0.0024 },
  { x: 0.42, y: 0.2, s: 0.24, t: 0.04, sp: 0.0018 },
  { x: 0.68, y: 0.46, s: 0.34, t: 0.06, sp: 0.003 },
  { x: 0.9, y: 0.27, s: 0.2, t: 0.036, sp: 0.0021 },
  { x: 0.24, y: 0.58, s: 0.38, t: 0.065, sp: 0.0027 },
];

// ------------------------------------------------------------------ sky + skyline

function drawSky(ctx: CanvasRenderingContext2D, view: View, time: number, t: number, camX: number): void {
  const { w, h, horizonY } = view;

  const g = ctx.createLinearGradient(0, 0, 0, horizonY + 2);
  g.addColorStop(0, mix('#1B2560', '#040718', t));
  g.addColorStop(0.45, mix('#7D3F8D', '#151238', t));
  g.addColorStop(0.74, mix('#F06568', '#3B1D61', t));
  g.addColorStop(1, mix('#FFC46E', '#B04785', t));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, horizonY + 2);

  if (t > 0.02) {
    for (const s of STARS) {
      const a = t * (0.4 + 0.6 * Math.abs(Math.sin(time * s.sp + s.ph)));
      if (a < 0.04) continue;
      fillCircle(ctx, s.x * w, s.y * horizonY, s.rad, rgba('#FFF3D6', a * 0.9));
    }
  }

  const sunX = w * 0.7 - camX * view.laneSpan * 0.12;
  const sunY = horizonY - h * 0.055 + t * h * 0.16;
  const sunR = Math.min(w, h) * 0.092;

  const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 4.4);
  glow.addColorStop(0, `rgba(255, 196, 110, ${0.55 * (1 - t * 0.6)})`);
  glow.addColorStop(0.45, `rgba(255, 120, 100, ${0.22 * (1 - t * 0.6)})`);
  glow.addColorStop(1, 'rgba(255, 120, 100, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, horizonY + 80);

  ctx.globalAlpha = 1 - t * 0.8;
  const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sg.addColorStop(0, '#FFEA98');
  sg.addColorStop(0.55, '#FFB25B');
  sg.addColorStop(1, '#FF6B6E');
  fillCircle(ctx, sunX, sunY, sunR, sg);
  ctx.globalAlpha = 1;

  // Soft paper-cut clouds.
  for (const c of CLOUDS) {
    const x = (((c.x + time * c.sp) % 1.25) - 0.12) * w - camX * view.laneSpan * 0.05;
    const y = horizonY * c.y;
    const cw = w * c.s;
    const ch = h * c.t;
    ctx.fillStyle = mix('#FFD3B0', '#5B3A8A', t);
    ctx.globalAlpha = 0.16 * (1 - t * 0.35);
    ctx.beginPath();
    ctx.ellipse(x, y, cw * 0.55, ch, 0, 0, Math.PI * 2);
    ctx.ellipse(x + cw * 0.32, y - ch * 0.35, cw * 0.34, ch * 0.8, 0, 0, Math.PI * 2);
    ctx.ellipse(x - cw * 0.36, y + ch * 0.18, cw * 0.3, ch * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSkyline(ctx: CanvasRenderingContext2D, view: View, t: number, camX: number): void {
  const { w, horizonY } = view;

  LAYERS.forEach((layer, li) => {
    const shift = -camX * view.laneSpan * layer.parallax;
    const color = mix(layer.day, layer.night, t);
    for (const b of layer.buildings) {
      const x = b.x * w + shift;
      const bw = b.w * w;
      const bh = b.h * horizonY * 1.45;
      const top = horizonY + 4 - bh;
      if (x + bw < -30 || x > w + 30) continue;

      ctx.fillStyle = color;
      ctx.fillRect(x, top, bw + 0.6, bh + 4);

      // Occasional roof step for a more interesting silhouette.
      if (b.water || b.antenna) {
        ctx.fillRect(x + bw * 0.22, top - bh * 0.08, bw * 0.56, bh * 0.09);
      }
      if (b.antenna) {
        const ax = x + bw * 0.5;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, bw * 0.035);
        ctx.beginPath();
        ctx.moveTo(ax, top - bh * 0.08);
        ctx.lineTo(ax, top - bh * 0.08 - Math.max(8, bw * 0.55));
        ctx.stroke();
        fillCircle(ctx, ax, top - bh * 0.08 - Math.max(8, bw * 0.55), Math.max(1.2, bw * 0.06), rgba('#FF6B6B', 0.65 + 0.25 * t));
      }
      if (b.water) {
        const wx = x + bw * 0.66;
        const ww = bw * 0.22;
        ctx.fillStyle = color;
        ctx.fillRect(wx, top - bh * 0.2, ww, bh * 0.13);
        ctx.fillRect(wx + ww * 0.1, top - bh * 0.08, Math.max(1, ww * 0.12), bh * 0.08);
        ctx.fillRect(wx + ww * 0.78, top - bh * 0.08, Math.max(1, ww * 0.12), bh * 0.08);
      }

      if (bw > 9 && bh > 12) {
        const cols = b.cols;
        const rows = Math.max(1, b.rows);
        const padX = bw * 0.14;
        const cw = (bw - padX * 2) / cols;
        const ch = (bh * 0.82) / rows;
        const ww = cw * 0.46;
        const wh = ch * 0.48;
        ctx.globalAlpha = layer.win * (0.75 + 0.25 * t);
        for (let k = 0; k < rows * cols; k++) {
          if (!(b.bits & (1 << k))) continue;
          const cx = x + padX + (k % cols) * cw + cw * 0.24;
          const cy = top + bh * 0.12 + Math.floor(k / cols) * ch + ch * 0.22;
          ctx.fillStyle = k % 9 === 4 ? '#63E1DC' : '#FFD58A';
          ctx.fillRect(cx, cy, ww, wh);
        }
        ctx.globalAlpha = 1;
      }
    }

    // Atmospheric gap between the layers.
    if (li < LAYERS.length - 1) {
      const haze = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 6);
      haze.addColorStop(0, 'rgba(0,0,0,0)');
      haze.addColorStop(1, rgba('#1A1440', 0.12 + 0.1 * t));
      ctx.fillStyle = haze;
      ctx.fillRect(0, horizonY - 26, w, 34);
    }
  });

  // Warm haze along the horizon.
  const hz = ctx.createLinearGradient(0, horizonY - view.h * 0.14, 0, horizonY + 10);
  hz.addColorStop(0, 'rgba(0,0,0,0)');
  hz.addColorStop(1, mix('#FF9B78', '#C05A95', t));
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = hz;
  ctx.fillRect(0, horizonY - view.h * 0.14, w, view.h * 0.14 + 10);
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ ground, track, walls, lamps

function drawGround(ctx: CanvasRenderingContext2D, view: View, eng: RunnerEngine, t: number, camX: number): void {
  const { w, h, horizonY, laneSpan, unitY } = view;

  const g = ctx.createLinearGradient(0, horizonY, 0, h);
  g.addColorStop(0, mix('#3E2F61', '#0E1230', t));
  g.addColorStop(0.5, mix('#231F44', '#080C20', t));
  g.addColorStop(1, mix('#15142E', '#04060F', t));
  ctx.fillStyle = g;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  if (t < 0.95) {
    const hg = ctx.createLinearGradient(0, horizonY - 6, 0, horizonY + 92);
    hg.addColorStop(0, rgba('#FFC27A', 0.22 * (1 - t)));
    hg.addColorStop(1, rgba('#FFC27A', 0));
    ctx.fillStyle = hg;
    ctx.fillRect(0, horizonY - 6, w, 100);
  }

  // Raised track bed.
  const nL = project(view, -1.78, 0, -1.6, camX);
  const nR = project(view, 1.78, 0, -1.6, camX);
  const fL = project(view, -1.78, 0, 80, camX);
  const fR = project(view, 1.78, 0, 80, camX);
  traceQuad(ctx, fL, fR, nR, nL);
  const tg = ctx.createLinearGradient(0, horizonY, 0, h);
  tg.addColorStop(0, mix('#3A2D5C', '#10142E', t));
  tg.addColorStop(0.4, mix('#2C254B', '#0C0F25', t));
  tg.addColorStop(1, mix('#1A1734', '#070916', t));
  ctx.fillStyle = tg;
  ctx.fill();

  // Glowing curb strips at the edge of the track bed.
  for (const side of [-1, 1] as const) {
    const a = project(view, side * 1.86, 0.05, 80, camX);
    const b = project(view, side * 1.78, 0.05, 80, camX);
    const c = project(view, side * 1.78, 0.05, -1.6, camX);
    const d = project(view, side * 1.86, 0.05, -1.6, camX);
    traceQuad(ctx, a, b, c, d);
    ctx.fillStyle = side < 0 ? rgba('#3ADFCF', 0.42) : rgba('#FFB347', 0.42);
    ctx.fill();
  }

  // Sleepers, scrolling with the world.
  const spacing = 1.7;
  const off = eng.distance % spacing;
  ctx.textBaseline = 'alphabetic';
  for (let k = 0; k < 62; k++) {
    const z = k * spacing - off;
    if (z < -1.55 || z > 78) continue;
    const s = scaleAt(view, z);
    const depth = Math.max(1, 0.055 * unitY * s);
    const alpha = clamp(1 - z / 92, 0, 1);
    for (const lane of [-1, 0, 1] as const) {
      const a = project(view, lane - 0.37, 0.005, z, camX);
      const b = project(view, lane + 0.37, 0.005, z, camX);
      const bw = b.x - a.x;
      if (bw < 1.5) continue;
      ctx.fillStyle = `rgba(10, 8, 26, ${0.64 * alpha})`;
      ctx.fillRect(a.x, a.y - depth * 0.5, bw, depth);
      ctx.fillStyle = `rgba(255, 205, 150, ${0.11 * alpha})`;
      ctx.fillRect(a.x, a.y - depth * 0.5, bw, Math.max(1, depth * 0.18));
    }
  }

  // Rails: one metallic strip pair per lane.
  const zs = [80, 55, 38, 26, 17, 11, 7, 4.5, 2.5, 1, -1.6];
  const halfRail = 0.03;
  const rg = ctx.createLinearGradient(0, horizonY, 0, h);
  rg.addColorStop(0, rgba('#FFF0D8', 0.1));
  rg.addColorStop(0.5, t > 0.5 ? 'rgba(186, 190, 228, 0.56)' : 'rgba(230, 214, 206, 0.62)');
  rg.addColorStop(1, t > 0.5 ? 'rgba(152, 168, 220, 0.94)' : 'rgba(255, 231, 202, 0.95)');
  ctx.fillStyle = rg;
  for (const lane of [-1, 0, 1] as const) {
    for (const rail of [-0.27, 0.27] as const) {
      ctx.beginPath();
      zs.forEach((z, i) => {
        const p = project(view, lane + rail - halfRail, 0.05, z, camX);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      for (let i = zs.length - 1; i >= 0; i--) {
        const p = project(view, lane + rail + halfRail, 0.05, zs[i], camX);
        ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  // Subtle warm light pooling on the track around the runner.
  if (laneSpan > 0) {
    const pg = ctx.createRadialGradient(view.cx, view.playerGroundY, 10, view.cx, view.playerGroundY, laneSpan * 2.6);
    pg.addColorStop(0, 'rgba(255, 214, 160, 0.07)');
    pg.addColorStop(1, 'rgba(255, 214, 160, 0)');
    ctx.fillStyle = pg;
    ctx.fillRect(0, horizonY, w, h - horizonY);
  }
}

function drawWalls(ctx: CanvasRenderingContext2D, view: View, eng: RunnerEngine, t: number, camX: number): void {
  const Z_NEAR = -1.15;
  const Z_FAR = 82;
  const WALL_X = 1.98;
  const TOP = 1.14;

  for (const side of [-1, 1] as const) {
    const pp = (y: number, z: number, inset = 0.015): Projected =>
      project(view, side * (WALL_X - inset), y, z, camX);

    // Wall body.
    const bf = pp(0, Z_FAR);
    const tf = pp(TOP, Z_FAR);
    const tn = pp(TOP, Z_NEAR);
    const bn = pp(0, Z_NEAR);
    traceQuad(ctx, bf, tf, tn, bn);
    const wg = ctx.createLinearGradient(0, view.horizonY, 0, view.h);
    wg.addColorStop(0, side < 0 ? mix('#2B2259', '#0B0E2A', t) : mix('#332761', '#0D112E', t));
    wg.addColorStop(1, side < 0 ? mix('#17143A', '#06081A', t) : mix('#1B163E', '#07091D', t));
    ctx.fillStyle = wg;
    ctx.fill();

    // Painted poster panels.
    const spacing = 7;
    const off = eng.distance % spacing;
    const baseIdx = Math.floor(eng.distance / spacing);
    for (let k = 13; k >= 0; k--) {
      const z0 = k * spacing - off + 0.4;
      const z1 = z0 + spacing - 0.8;
      if (z1 < Z_NEAR || z0 > Z_FAR) continue;
      const za = Math.max(z0, Z_NEAR);
      const zb = Math.min(z1, Z_FAR);
      if (zb - za < 0.15) continue;

      const fade = clamp(1 - za / 92, 0, 1);
      const col = PANEL_COLORS[(baseIdx + k + (side > 0 ? 3 : 0)) % PANEL_COLORS.length];

      traceQuad(ctx, pp(0.16, zb), pp(0.98, zb), pp(0.98, za), pp(0.16, za));
      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = col;
      ctx.fill();

      // A dark handrail band across each panel gives the wall some structure.
      const m0 = za + (zb - za) * 0.2;
      const m1 = zb - (zb - za) * 0.2;
      traceQuad(ctx, pp(0.5, m1), pp(0.58, m1), pp(0.58, m0), pp(0.5, m0));
      ctx.fillStyle = 'rgba(10, 12, 32, 0.3)';
      ctx.fill();

      // Corner rivets.
      const dotR = Math.max(0.8, 0.035 * view.laneSpan * scaleAt(view, za));
      const d1 = pp(0.88, za + (zb - za) * 0.14);
      const d2 = pp(0.88, zb - (zb - za) * 0.14);
      fillCircle(ctx, d1.x, d1.y, dotR, 'rgba(255,255,255,0.35)');
      fillCircle(ctx, d2.x, d2.y, dotR, 'rgba(255,255,255,0.35)');
      ctx.globalAlpha = 1;
    }

    // Neon rail along the top of the wall.
    traceQuad(ctx, pp(TOP + 0.02, Z_FAR, 0.03), pp(TOP + 0.1, Z_FAR, 0.03), pp(TOP + 0.1, Z_NEAR, 0.03), pp(TOP + 0.02, Z_NEAR, 0.03));
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = side < 0 ? '#38E2CD' : '#FFB44B';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawLamps(ctx: CanvasRenderingContext2D, view: View, eng: RunnerEngine, t: number, camX: number): void {
  const spacing = 18;
  const off = eng.distance % spacing;
  ctx.lineCap = 'round';

  for (let k = 5; k >= 0; k--) {
    const z = k * spacing - off + 5;
    if (z < 1.2 || z > 85) continue;
    const s = scaleAt(view, z);
    const fade = clamp(1 - z / 96, 0, 1);
    if (fade < 0.03) continue;

    for (const side of [-1, 1] as const) {
      const base = project(view, side * 1.92, 0, z, camX);
      const top = project(view, side * 1.92, 3.2, z, camX);
      const ctrl = project(view, side * 1.68, 3.68, z, camX);
      const lamp = project(view, side * 1.14, 3.56, z, camX);

      ctx.strokeStyle = rgba('#0A0B20', 0.92 * fade);
      ctx.lineWidth = Math.max(1.4, 0.07 * view.laneSpan * s);
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, lamp.x, lamp.y);
      ctx.stroke();

      // Lamp housing.
      ctx.strokeStyle = rgba('#FFE8B0', 0.85 * fade);
      ctx.lineWidth = Math.max(1.2, 0.055 * view.laneSpan * s);
      ctx.beginPath();
      ctx.moveTo(lamp.x - 8 * s * (side < 0 ? 1 : -1), lamp.y - 3 * s);
      ctx.lineTo(lamp.x + 9 * s * (side < 0 ? -1 : 1), lamp.y + 2 * s);
      ctx.stroke();

      const r = Math.max(6, 0.3 * view.laneSpan * s);
      const dim = 0.7 + 0.3 * t;
      const glow = ctx.createRadialGradient(lamp.x, lamp.y + 4 * s, 0, lamp.x, lamp.y + 4 * s, r * 2.8);
      glow.addColorStop(0, `rgba(255, 230, 165, ${0.8 * fade * dim})`);
      glow.addColorStop(0.32, `rgba(255, 188, 108, ${0.3 * fade * dim})`);
      glow.addColorStop(1, 'rgba(255, 180, 90, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y + 4 * s, r * 2.8, 0, Math.PI * 2);
      ctx.fill();
      fillCircle(ctx, lamp.x, lamp.y + 4 * s, Math.max(1.4, r * 0.3), rgba('#FFF5D6', 0.92 * fade));
    }
  }
}

// ------------------------------------------------------------------ trains, barriers, gates

function drawTrain(
  ctx: CanvasRenderingContext2D,
  view: View,
  eng: RunnerEngine,
  camX: number,
  o: Obstacle,
  time: number,
): void {
  const relF = o.wz - eng.distance;
  const relB = relF + o.length;
  if (relB < -1.58) return;

  const zF = Math.max(relF, -1.55);
  const zB = relB;
  if (zB <= zF + 0.02) return;

  const theme = TRAIN_THEMES[((o.colorIdx % TRAIN_THEMES.length) + TRAIN_THEMES.length) % TRAIN_THEMES.length];
  const half = 0.335;
  const lane = o.lane;
  const ep = (x: number, y: number, z: number): Projected => project(view, x, y, z, camX);
  const sF = scaleAt(view, zF);

  // Shadow under the whole carriage.
  traceQuad(
    ctx,
    ep(lane - half * 1.13, 0, zF),
    ep(lane + half * 1.13, 0, zF),
    ep(lane + half * 1.13, 0, zB),
    ep(lane - half * 1.13, 0, zB),
  );
  ctx.fillStyle = 'rgba(4, 5, 18, 0.34)';
  ctx.fill();

  // Visible side faces (the ones turned toward the camera).
  const drawSide = (edgeWorldX: number, outward: number): void => {
    const x = edgeWorldX + outward * 0.006;
    const topF = ep(x, TRAIN_H, zF);
    const topB = ep(x, TRAIN_H, zB);
    const botB = ep(x, 0, zB);
    const botF = ep(x, 0, zF);

    traceQuad(ctx, topF, topB, botB, botF);
    ctx.fillStyle = theme.side;
    ctx.fill();

    // Windows along the side.
    const n = Math.max(1, Math.min(7, Math.floor((o.length - 2.3) / 2.25)));
    for (let i = 0; i < n; i++) {
      let za = relF + 1.65 + i * 2.25;
      let zb = za + 0.95;
      if (zb > relB - 0.35) break;
      if (zb <= -1.48) continue;
      za = Math.max(za, -1.52);
      if (zb - za < 0.12) continue;
      traceQuad(ctx, ep(x, TRAIN_H - 0.36, zb), ep(x, TRAIN_H - 0.8, zb), ep(x, TRAIN_H - 0.8, za), ep(x, TRAIN_H - 0.36, za));
      ctx.fillStyle = '#FFE2A0';
      ctx.fill();
      ctx.strokeStyle = 'rgba(8, 10, 28, 0.55)';
      ctx.lineWidth = Math.max(0.7, 1.2 * scaleAt(view, (za + zb) / 2));
      ctx.stroke();
    }

    // Accent stripe.
    traceQuad(ctx, ep(x, 0.72, zF), ep(x, 0.83, zF), ep(x, 0.83, zB), ep(x, 0.72, zB));
    ctx.fillStyle = rgba(theme.stripe, 0.9);
    ctx.fill();

    // Dark skirt.
    traceQuad(ctx, ep(x, 0.28, zF), ep(x, 0.28, zB), ep(x, 0, zB), ep(x, 0, zF));
    ctx.fillStyle = 'rgba(6, 8, 24, 0.38)';
    ctx.fill();

    // Outline.
    ctx.beginPath();
    ctx.moveTo(topF.x, topF.y);
    ctx.lineTo(topB.x, topB.y);
    ctx.lineTo(botB.x, botB.y);
    ctx.lineTo(botF.x, botF.y);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(6, 8, 24, 0.85)';
    ctx.lineWidth = Math.max(1, 2 * sF);
    ctx.stroke();
  };

  if (camX > lane + half - 0.02) drawSide(lane + half, 1);
  if (camX < lane - half + 0.02) drawSide(lane - half, -1);

  // Roof.
  const rFL = ep(lane - half, TRAIN_H, zF);
  const rFR = ep(lane + half, TRAIN_H, zF);
  const rBR = ep(lane + half, TRAIN_H, zB);
  const rBL = ep(lane - half, TRAIN_H, zB);
  traceQuad(ctx, rFL, rFR, rBR, rBL);
  const gm = ctx.createLinearGradient((rFL.x + rFR.x) / 2, (rFL.y + rFR.y) / 2, (rBL.x + rBR.x) / 2, (rBL.y + rBR.y) / 2);
  gm.addColorStop(0, theme.light);
  gm.addColorStop(0.32, theme.base);
  gm.addColorStop(1, theme.dark);
  ctx.fillStyle = gm;
  ctx.fill();
  ctx.strokeStyle = 'rgba(6, 8, 24, 0.85)';
  ctx.lineWidth = Math.max(1, 2.2 * sF);
  ctx.stroke();

  // Centre strip on the roof.
  {
    const c0 = Math.max(zF + 0.3, -1.3);
    const c1 = zB - 0.2;
    if (c1 > c0 + 0.2) {
      traceQuad(ctx, ep(lane - 0.055, TRAIN_H + 0.006, c0), ep(lane + 0.055, TRAIN_H + 0.006, c0), ep(lane + 0.055, TRAIN_H + 0.006, c1), ep(lane - 0.055, TRAIN_H + 0.006, c1));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.17)';
      ctx.fill();
    }
  }

  // Roof vents.
  for (let i = 0; i < 6; i++) {
    const zc = relF + 3.2 + i * 3.4;
    if (zc <= -1.1 || zc >= relB - 1.4 || zc > 72) continue;
    traceQuad(ctx, ep(lane - 0.1, TRAIN_H + 0.012, zc), ep(lane + 0.1, TRAIN_H + 0.012, zc), ep(lane + 0.1, TRAIN_H + 0.012, zc + 0.55), ep(lane - 0.1, TRAIN_H + 0.012, zc + 0.55));
    ctx.fillStyle = 'rgba(6, 8, 24, 0.32)';
    ctx.fill();
  }

  // Front face. It disappears once the carriage is passing the camera.
  if (relF > -1.3) {
    const sf = scaleAt(view, relF);
    const centre = project(view, lane, 0, relF, camX);
    const topY = centre.y - TRAIN_H * view.unitY * sf;
    const botY = centre.y;
    const halfW = half * view.laneSpan * sf;
    const wF = halfW * 2;
    const hF = botY - topY;
    if (hF > 2 && halfW > 1) {
      // Headlight bloom.
      const bloom = ctx.createRadialGradient(centre.x, topY + hF * 0.64, 0, centre.x, topY + hF * 0.64, halfW * 2.4);
      bloom.addColorStop(0, 'rgba(255, 232, 160, 0.34)');
      bloom.addColorStop(1, 'rgba(255, 232, 160, 0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(centre.x - halfW * 2.6, topY - hF * 0.2, halfW * 5.2, hF * 1.5);

      const radius = halfW * 0.42;
      ctx.save();
      roundRectPath(ctx, centre.x - halfW, topY, wF, hF, radius);
      const fg = ctx.createLinearGradient(0, topY, 0, botY);
      fg.addColorStop(0, theme.light);
      fg.addColorStop(0.35, theme.base);
      fg.addColorStop(1, theme.dark);
      ctx.fillStyle = fg;
      ctx.fill();
      ctx.clip();

      // Gloss band.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.fillRect(centre.x - halfW, topY, wF, hF * 0.16);

      // Windshield.
      const ww = halfW * 1.38;
      const wh = hF * 0.255;
      const wx = centre.x - ww / 2;
      const wy = topY + hF * 0.17;
      const wr = Math.min(ww, wh) * 0.24;
      roundRectPath(ctx, wx, wy, ww, wh, wr);
      const wg = ctx.createLinearGradient(0, wy, 0, wy + wh);
      wg.addColorStop(0, '#21365F');
      wg.addColorStop(1, '#0D1735');
      ctx.fillStyle = wg;
      ctx.fill();
      ctx.save();
      roundRectPath(ctx, wx, wy, ww, wh, wr);
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.12, wy);
      ctx.lineTo(wx + ww * 0.34, wy);
      ctx.lineTo(wx + ww * 0.16, wy + wh);
      ctx.lineTo(wx - ww * 0.06, wy + wh);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.46, wy);
      ctx.lineTo(wx + ww * 0.56, wy);
      ctx.lineTo(wx + ww * 0.38, wy + wh);
      ctx.lineTo(wx + ww * 0.28, wy + wh);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(6, 8, 26, 0.8)';
      ctx.lineWidth = Math.max(1, 2.2 * sf);
      roundRectPath(ctx, wx, wy, ww, wh, wr);
      ctx.stroke();

      if (halfW > 8) {
        // Accent stripe above the bumper.
        ctx.fillStyle = theme.stripe;
        ctx.fillRect(centre.x - halfW, botY - hF * 0.255, wF, hF * 0.052);
        // Bumper.
        ctx.fillStyle = 'rgba(7, 9, 28, 0.86)';
        ctx.fillRect(centre.x - halfW, botY - hF * 0.14, wF, hF * 0.14);
        ctx.fillStyle = theme.base;
        ctx.fillRect(centre.x - halfW, botY - hF * 0.14, wF, hF * 0.024);
      }
      ctx.restore();

      roundRectPath(ctx, centre.x - halfW, topY, wF, hF, radius);
      ctx.strokeStyle = 'rgba(6, 8, 26, 0.92)';
      ctx.lineWidth = Math.max(1.2, 2.6 * sf);
      ctx.stroke();

      // Destination board.
      if (halfW > 13) {
        const sw = halfW * 0.8;
        const sh = hF * 0.075;
        roundRectPath(ctx, centre.x - sw / 2, topY + hF * 0.045, sw, sh, sh * 0.3);
        ctx.fillStyle = '#11132C';
        ctx.fill();
        ctx.fillStyle = '#FFE3A6';
        ctx.font = `${Math.max(6, Math.round(sh * 0.8))}px "Lilita One", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(theme.sign, centre.x, topY + hF * 0.045 + sh * 0.54);
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
      }

      // Headlights.
      if (halfW > 7) {
        const hy = topY + hF * 0.64;
        const hx = halfW * 0.58;
        const hr = Math.max(1.6, halfW * 0.14);
        for (const side of [-1, 1] as const) {
          const lx = centre.x + side * hx;
          const lg = ctx.createRadialGradient(lx, hy, 0, lx, hy, hr * 3.4);
          lg.addColorStop(0, 'rgba(255, 246, 200, 0.95)');
          lg.addColorStop(0.35, 'rgba(255, 225, 150, 0.5)');
          lg.addColorStop(1, 'rgba(255, 225, 150, 0)');
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.arc(lx, hy, hr * 3.4, 0, Math.PI * 2);
          ctx.fill();
          fillCircle(ctx, lx, hy, hr * 0.62, '#FFF6CC');
        }
      }

      // Moving glint on the windshield.
      if (halfW > 18) {
        const glint = 0.5 + 0.5 * Math.sin(time * 1.6 + o.id);
        ctx.fillStyle = `rgba(255, 255, 255, ${0.06 + glint * 0.1})`;
        ctx.beginPath();
        ctx.ellipse(centre.x - halfW * 0.25, topY + hF * 0.3, halfW * 0.22, hF * 0.035, -0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawBarrier(
  ctx: CanvasRenderingContext2D,
  view: View,
  eng: RunnerEngine,
  camX: number,
  o: Obstacle,
): void {
  const rel = o.wz - eng.distance;
  if (rel < -1.55 || rel > 92) return;
  const z = Math.max(rel, -1.55);
  const s = scaleAt(view, z);
  const g = project(view, o.lane, 0, z, camX);
  if (g.x < -view.w * 0.5 || g.x > view.w * 1.5) return;

  const wpx = 0.68 * view.laneSpan * s;
  const x = g.x - wpx / 2;
  const topBoard = g.y - 0.58 * view.unitY * s;
  const botBoard = g.y - 0.2 * view.unitY * s;
  const bh = botBoard - topBoard;
  if (wpx < 1 || bh < 1) return;
  const postW = Math.max(1, wpx * 0.088);
  const radius = Math.min(bh * 0.24, wpx * 0.09);

  // Ground shadow.
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(1, 0.3);
  fillCircle(ctx, 0, 0, wpx * 0.58, rgba('#050614', 0.3));
  ctx.restore();

  // Posts.
  for (const side of [-1, 1] as const) {
    const px = side < 0 ? x + wpx * 0.17 : x + wpx * 0.83 - postW;
    roundRectPath(ctx, px, topBoard + bh * 0.2, postW, g.y - topBoard - bh * 0.2, postW * 0.35);
    ctx.fillStyle = '#1A1E3E';
    ctx.fill();
    ctx.strokeStyle = rgba('#080A1C', 0.9);
    ctx.lineWidth = Math.max(1, 1.6 * s);
    ctx.stroke();
    fillCircle(ctx, px + postW / 2, g.y - postW * 0.3, Math.max(1, postW * 0.55), rgba('#FFD46A', 0.5));
  }

  // Striped board.
  ctx.save();
  roundRectPath(ctx, x, topBoard, wpx, bh, radius);
  ctx.clip();
  const bg = ctx.createLinearGradient(0, topBoard, 0, botBoard);
  bg.addColorStop(0, '#FF8B6A');
  bg.addColorStop(0.5, '#FF614F');
  bg.addColorStop(1, '#C93D45');
  ctx.fillStyle = bg;
  ctx.fillRect(x, topBoard, wpx, bh);

  const step = Math.max(3, wpx * 0.2);
  const slant = bh * 0.55;
  for (let sx = x - slant - step * 2; sx < x + wpx + step; sx += step * 2) {
    ctx.beginPath();
    ctx.moveTo(sx, topBoard);
    ctx.lineTo(sx + step * 0.62, topBoard);
    ctx.lineTo(sx + step * 0.62 - slant, botBoard);
    ctx.lineTo(sx - slant, botBoard);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 240, 214, 0.92)';
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(x, topBoard, wpx, bh * 0.22);
  ctx.restore();

  roundRectPath(ctx, x, topBoard, wpx, bh, radius);
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = Math.max(1.2, 3 * s);
  ctx.stroke();

  if (wpx > 26) {
    // Two up-chevrons: this one is for jumping.
    const cxm = g.x;
    const cy = topBoard + bh * 0.54;
    const cw = wpx * 0.17;
    const chh = bh * 0.17;
    ctx.strokeStyle = '#1A1E3E';
    ctx.lineWidth = Math.max(1.5, wpx * 0.05);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const dy of [-chh * 0.9, chh * 0.55]) {
      ctx.beginPath();
      ctx.moveTo(cxm - cw, cy + dy + chh);
      ctx.lineTo(cxm, cy + dy);
      ctx.lineTo(cxm + cw, cy + dy + chh);
      ctx.stroke();
    }
    // Warning lamps.
    for (const side of [-1, 1] as const) {
      const lx = cxm + side * wpx * 0.42;
      const ly = topBoard + bh * 0.1;
      const hr = Math.max(1.6, wpx * 0.036);
      fillCircle(ctx, lx, ly, hr * 2.2, rgba('#FFE08A', 0.25));
      fillCircle(ctx, lx, ly, hr, '#FFF1B5');
    }
  }
}

function drawGate(
  ctx: CanvasRenderingContext2D,
  view: View,
  eng: RunnerEngine,
  camX: number,
  o: Obstacle,
): void {
  const rel = o.wz - eng.distance;
  if (rel < -1.55 || rel > 92) return;
  const z = Math.max(rel, -1.55);
  const s = scaleAt(view, z);
  const g = project(view, o.lane, 0, z, camX);
  if (g.x < -view.w * 0.5 || g.x > view.w * 1.5) return;

  const wpx = 0.86 * view.laneSpan * s;
  const x = g.x - wpx / 2;
  const postW = Math.max(1, 0.085 * view.laneSpan * s);
  const bottomBeam = g.y - 0.64 * view.unitY * s;
  const topBeam = g.y - 1.06 * view.unitY * s;
  const topPost = g.y - 1.38 * view.unitY * s;
  const bh = bottomBeam - topBeam;
  if (wpx < 1 || bh < 1) return;

  // Shadow.
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(1, 0.28);
  fillCircle(ctx, 0, 0, wpx * 0.56, rgba('#050614', 0.26));
  ctx.restore();

  // Side posts.
  for (const side of [-1, 1] as const) {
    const px = side < 0 ? x : x + wpx - postW;
    const pr = postW * 0.4;
    ctx.save();
    roundRectPath(ctx, px, topPost, postW, g.y - topPost, pr);
    ctx.clip();
    const pg = ctx.createLinearGradient(px, 0, px + postW, 0);
    pg.addColorStop(0, '#33365F');
    pg.addColorStop(0.5, '#202344');
    pg.addColorStop(1, '#11132C');
    ctx.fillStyle = pg;
    ctx.fillRect(px, topPost, postW, g.y - topPost);
    // Hazard bands on the posts.
    const band = Math.max(4, (g.y - topPost) * 0.055);
    for (let by = topPost - band; by < g.y; by += band * 4) {
      ctx.fillStyle = 'rgba(255, 107, 93, 0.85)';
      ctx.fillRect(px, by, postW, band * 1.2);
    }
    ctx.restore();
    roundRectPath(ctx, px, topPost, postW, g.y - topPost, pr);
    ctx.strokeStyle = '#0A0C20';
    ctx.lineWidth = Math.max(1, 2.2 * s);
    ctx.stroke();
  }

  // Overhead beam.
  const radius = bh * 0.22;
  ctx.save();
  roundRectPath(ctx, x, topBeam, wpx, bh, radius);
  ctx.clip();
  const gg = ctx.createLinearGradient(0, topBeam, 0, bottomBeam);
  gg.addColorStop(0, '#FFE17E');
  gg.addColorStop(0.45, '#FFC247');
  gg.addColorStop(1, '#E9951E');
  ctx.fillStyle = gg;
  ctx.fillRect(x, topBeam, wpx, bh);
  // Dark chevron stripes.
  const step = Math.max(4, wpx * 0.2);
  const slant = bh * 0.6;
  for (let sx = x - slant - step * 2; sx < x + wpx + step; sx += step * 2) {
    ctx.beginPath();
    ctx.moveTo(sx, topBeam);
    ctx.lineTo(sx + step * 0.62, topBeam);
    ctx.lineTo(sx + step * 0.62 - slant, bottomBeam);
    ctx.lineTo(sx - slant, bottomBeam);
    ctx.closePath();
    ctx.fillStyle = 'rgba(26, 30, 62, 0.9)';
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fillRect(x, topBeam, wpx, bh * 0.2);
  ctx.restore();

  roundRectPath(ctx, x, topBeam, wpx, bh, radius);
  ctx.strokeStyle = '#11132C';
  ctx.lineWidth = Math.max(1.2, 3 * s);
  ctx.stroke();

  // Glowing underside strip.
  ctx.fillStyle = '#FF6B5D';
  ctx.fillRect(x + wpx * 0.06, bottomBeam - Math.max(1.4, bh * 0.07), wpx * 0.88, Math.max(1.4, bh * 0.07));

  // Central plate with down-chevrons: roll under.
  if (wpx > 34) {
    const pw = wpx * 0.36;
    const ph = bh * 0.68;
    const px = g.x - pw / 2;
    const py = topBeam + (bh - ph) / 2;
    roundRectPath(ctx, px, py, pw, ph, ph * 0.18);
    ctx.fillStyle = '#161A39';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1, 1.4 * s);
    ctx.stroke();

    const cw = pw * 0.26;
    const chh = ph * 0.2;
    ctx.strokeStyle = '#FFF0D2';
    ctx.lineWidth = Math.max(1.5, pw * 0.11);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const dy of [-chh * 0.55, chh * 0.65]) {
      ctx.beginPath();
      ctx.moveTo(g.x - cw, py + ph * 0.5 + dy - chh);
      ctx.lineTo(g.x, py + ph * 0.5 + dy);
      ctx.lineTo(g.x + cw, py + ph * 0.5 + dy - chh);
      ctx.stroke();
    }
  }

  // Amber beacons on top of the beam.
  for (const side of [-1, 1] as const) {
    const lx = g.x + side * wpx * 0.42;
    const ly = topBeam - bh * 0.02;
    const lr = Math.max(1.6, wpx * 0.032);
    fillCircle(ctx, lx, ly, lr * 2.4, rgba('#FFC46B', 0.28));
    fillCircle(ctx, lx, ly, lr, '#FFF3C4');
  }
}

// ------------------------------------------------------------------ pickups

function drawPowerIcon(
  ctx: CanvasRenderingContext2D,
  power: PowerType,
  x: number,
  y: number,
  size: number,
  color: string,
  dark: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  if (power === 'shield') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.82, -size * 0.62);
    ctx.lineTo(size * 0.76, size * 0.14);
    ctx.quadraticCurveTo(size * 0.6, size * 0.72, 0, size);
    ctx.quadraticCurveTo(-size * 0.6, size * 0.72, -size * 0.76, size * 0.14);
    ctx.lineTo(-size * 0.82, -size * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = dark;
    ctx.lineWidth = size * 0.22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.3, 0);
    ctx.lineTo(-size * 0.07, size * 0.26);
    ctx.lineTo(size * 0.36, -size * 0.26);
    ctx.stroke();
  } else if (power === 'magnet') {
    ctx.rotate(-0.45);
    ctx.strokeStyle = color;
    ctx.lineWidth = size * 0.42;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(0, size * 0.06, size * 0.56, 0, Math.PI, false);
    ctx.lineTo(-size * 0.56, -size * 0.56);
    ctx.moveTo(size * 0.56, size * 0.06);
    ctx.lineTo(size * 0.56, -size * 0.56);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(size * 0.33, -size * 0.72, size * 0.46, size * 0.22);
    ctx.fillRect(-size * 0.79, -size * 0.72, size * 0.46, size * 0.22);
  } else {
    ctx.fillStyle = color;
    ctx.font = `${Math.round(size * 1.35)}px "Lilita One", "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('2×', 0, size * 0.08);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
}

function drawPickup(
  ctx: CanvasRenderingContext2D,
  view: View,
  eng: RunnerEngine,
  camX: number,
  b: Pickup,
  time: number,
): void {
  const rel = b.wz - eng.distance;
  if (b.collected || rel < -1.55 || rel > 90) return;
  const z = Math.max(rel, -1.55);
  const s = scaleAt(view, z);
  const bob = b.kind === 'power' ? Math.sin(time * 2.8 + b.id * 1.7) * 0.07 : 0;
  const p = project(view, b.lane, b.y + bob, z, camX);
  if (p.x < -120 || p.x > view.w + 120) return;

  if (b.kind === 'coin') {
    const r = Math.max(1.2, 0.135 * view.laneSpan * s);
    if (s > 0.24) {
      const g = project(view, b.lane, 0, z, camX);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.scale(1, 0.3);
      fillCircle(ctx, 0, 0, r * 0.9, rgba('#050614', 0.2 * s + 0.08));
      ctx.restore();
    }
    if (r > 4) {
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.5);
      glow.addColorStop(0, rgba('#FFD24A', 0.32));
      glow.addColorStop(1, rgba('#FFD24A', 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const spin = Math.max(0.24, Math.abs(Math.cos(time * 4.6 + b.id * 1.13)));
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * spin * 1.08, r * 1.08, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#B97412';
    ctx.fill();
    const cg = ctx.createLinearGradient(-r, -r, r, r);
    cg.addColorStop(0, '#FFF3B0');
    cg.addColorStop(0.45, '#FFC63E');
    cg.addColorStop(1, '#F09A17');
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(0.6, r * spin * 0.82), r * 0.82, 0, 0, Math.PI * 2);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 248, 214, 0.85)';
    ctx.lineWidth = Math.max(0.8, r * 0.11);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(0.4, r * spin * 0.58), r * 0.58, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (r > 7) {
      ctx.fillStyle = 'rgba(255, 252, 232, 0.9)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.22 * spin, -r * 0.32, r * 0.2 * spin, r * 0.16, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Power-up token.
  const power = b.power ?? 'shield';
  const meta = POWER_META[power];
  const r = 0.3 * view.laneSpan * s;
  if (r < 1.2) return;

  const g = project(view, b.lane, 0, z, camX);
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(1, 0.32);
  fillCircle(ctx, 0, 0, r * 0.95, rgba('#050614', 0.24));
  ctx.restore();

  const pulse = 0.7 + 0.3 * Math.sin(time * 4 + b.id);
  const glow = ctx.createRadialGradient(p.x, p.y, r * 0.3, p.x, p.y, r * 2.6);
  glow.addColorStop(0, rgba(meta.color, 0.45 * pulse));
  glow.addColorStop(1, rgba(meta.color, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.sin(time * 2.3 + b.id) * 0.1);

  ctx.strokeStyle = rgba(meta.color, 0.6);
  ctx.lineWidth = Math.max(1, 1.8 * s);
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.34, 0, Math.PI * 2);
  ctx.stroke();

  roundRectPath(ctx, -r, -r, r * 2, r * 2, r * 0.34);
  const pg = ctx.createLinearGradient(0, -r, 0, r);
  pg.addColorStop(0, meta.color);
  pg.addColorStop(1, meta.dark);
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = '#0B1026';
  ctx.lineWidth = Math.max(1.2, 2.2 * s);
  ctx.stroke();

  roundRectPath(ctx, -r * 0.72, -r * 0.76, r * 1.44, r * 0.5, r * 0.22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fill();

  drawPowerIcon(ctx, power, 0, r * 0.04, r * 0.6, '#FFF7E8', meta.dark);
  ctx.restore();
}

// ------------------------------------------------------------------ the runner

function supportHeightAt(eng: RunnerEngine): number {
  const p = eng.player;
  for (const o of eng.obstacles) {
    if (o.kind !== 'train' || o.lane !== p.lane) continue;
    const front = o.wz - eng.distance;
    if (front <= HIT_Z && front + o.length >= -0.25) return TRAIN_H;
  }
  return 0;
}

function drawRunnerBody(
  ctx: CanvasRenderingContext2D,
  runPhase: number,
  time: number,
  air: boolean,
): void {
  const phase = runPhase;
  const sway = Math.sin(phase * 0.5 + time * 3) * 10;

  // Scarf tail, drawn first so it sits behind the body.
  ctx.fillStyle = '#F4565D';
  ctx.beginPath();
  ctx.moveTo(-8, -126);
  if (air) {
    ctx.bezierCurveTo(-38, -132, -64, -160 + sway, -98, -146 + sway);
    ctx.bezierCurveTo(-66, -142 + sway, -42, -120, -10, -114);
  } else {
    ctx.bezierCurveTo(-40, -132 + sway, -66, -112 - sway, -98, -118 + sway * 0.6);
    ctx.bezierCurveTo(-68, -100 - sway, -42, -110 + sway, -8, -112);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // A bright stripe on the scarf.
  ctx.strokeStyle = '#FF9B86';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-20, -122 + sway * 0.2);
  ctx.quadraticCurveTo(-48, -122 - sway * 0.4, -76, -117 + sway * 0.5);
  ctx.stroke();

  // Legs.
  for (const side of [-1, 1] as const) {
    const lp = phase + (side < 0 ? 0 : Math.PI);
    const lift = air ? 24 : Math.max(0, Math.sin(lp)) * 26;
    const swing = air ? 0 : Math.cos(lp) * 5;
    const hipX = side * 17;
    const hipY = -86;
    const footX = side * 18 + swing + (air ? side * 4 : 0);
    const footY = air ? -36 - lift * 0.4 : -10 - lift;

    capsule(ctx, hipX, hipY, footX, footY, 25, '#13152F');
    capsule(ctx, hipX, hipY, footX, footY, 19, '#263566');

    ctx.save();
    ctx.translate(footX + side * 3, footY + 4);
    ctx.rotate(side * -0.12);
    roundRectPath(ctx, -15, -8, 30, 15, 7);
    ctx.fillStyle = '#FFF0D2';
    ctx.fill();
    ctx.strokeStyle = '#13152F';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#F4565D';
    ctx.fillRect(-11, 2, 22, 4);
    ctx.restore();
  }

  // Arms.
  for (const side of [-1, 1] as const) {
    const ap = phase + (side < 0 ? Math.PI : 0);
    const lift = Math.max(0, Math.sin(ap)) * 14;
    const shoulderX = side * 27;
    const shoulderY = -114;
    let elbowX: number;
    let elbowY: number;
    let handX: number;
    let handY: number;
    if (air) {
      elbowX = side * 44;
      elbowY = -130;
      handX = side * 40;
      handY = -158;
    } else {
      elbowX = side * 38;
      elbowY = -98 - lift * 0.3;
      handX = side * 40 + Math.cos(ap) * 4;
      handY = -82 - lift;
    }
    capsule(ctx, shoulderX, shoulderY, elbowX, elbowY, 18, '#13152F');
    capsule(ctx, shoulderX, shoulderY, elbowX, elbowY, 13, '#FFF0D2');
    capsule(ctx, elbowX, elbowY, handX, handY, 18, '#13152F');
    capsule(ctx, elbowX, elbowY, handX, handY, 13, '#FFF0D2');
    fillCircle(ctx, handX, handY, 8, '#F3B78F');
    ctx.strokeStyle = '#13152F';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(handX, handY, 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Hoodie torso.
  roundRectPath(ctx, -31, -128, 62, 68, 21);
  ctx.fillStyle = '#FFF0D2';
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  roundRectPath(ctx, -21, -71, 42, 9, 4);
  ctx.fillStyle = '#E8D3AE';
  ctx.fill();

  // Backpack straps.
  capsule(ctx, -25, -122, -27, -88, 8, '#1B2448');
  capsule(ctx, 25, -122, 27, -88, 8, '#1B2448');

  // Backpack.
  roundRectPath(ctx, -24, -119, 48, 58, 14);
  ctx.fillStyle = '#17A7A3';
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.strokeStyle = '#0E747D';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, -118, 10, Math.PI, 0);
  ctx.stroke();

  roundRectPath(ctx, -16, -93, 32, 24, 8);
  ctx.fillStyle = '#FFD15C';
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(19, 21, 47, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-10, -88);
  ctx.lineTo(10, -88);
  ctx.stroke();

  // Lightning patch.
  fillCircle(ctx, 0, -104, 7.5, '#F4565D');
  ctx.fillStyle = '#FFF0D2';
  ctx.beginPath();
  ctx.moveTo(1, -109);
  ctx.lineTo(-4, -103);
  ctx.lineTo(0, -103);
  ctx.lineTo(-1, -98);
  ctx.lineTo(4, -105);
  ctx.lineTo(0, -105);
  ctx.closePath();
  ctx.fill();

  // Scarf wrap.
  roundRectPath(ctx, -25, -135, 50, 15, 7.5);
  ctx.fillStyle = '#F4565D';
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#FF9B86';
  ctx.fillRect(-12, -132, 24, 3.5);

  // Back of the head: hair, tuft, headphones.
  fillCircle(ctx, 0, -156, 26, '#202447');
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, -156, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#202447';
  ctx.beginPath();
  ctx.moveTo(-7, -180);
  ctx.quadraticCurveTo(3, -197, 13, -180);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 3;
  ctx.stroke();
  // Hair shine.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, -155, 16, Math.PI * 1.12, Math.PI * 1.42);
  ctx.stroke();

  // Headphone band.
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(0, -156, 27, Math.PI * 1.07, Math.PI * 1.93);
  ctx.stroke();
  ctx.strokeStyle = '#FF6B5D';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, -156, 27, Math.PI * 1.07, Math.PI * 1.93);
  ctx.stroke();

  // Ear cups.
  for (const side of [-1, 1] as const) {
    const ex = side === 1 ? 21 : -33;
    roundRectPath(ctx, ex, -169, 12, 25, 6);
    ctx.fillStyle = '#FF6B5D';
    ctx.fill();
    ctx.strokeStyle = '#13152F';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(ex + (side === 1 ? 3 : 6), -164, 3, 12);
  }
}

function drawRoll(ctx: CanvasRenderingContext2D, rollAngle: number): void {
  ctx.save();
  ctx.translate(0, -36);
  ctx.rotate(rollAngle);
  fillCircle(ctx, 0, 0, 38, '#13152F');
  fillCircle(ctx, 0, 0, 34, '#17A7A3');

  // Cream hoodie wedge.
  ctx.fillStyle = '#FFF0D2';
  ctx.beginPath();
  ctx.arc(0, 0, 30, -1.25, 0.55);
  ctx.quadraticCurveTo(8, 2, -19, -13);
  ctx.closePath();
  ctx.fill();

  // Tucked legs.
  ctx.fillStyle = '#263566';
  ctx.beginPath();
  ctx.arc(0, 0, 30, 2.2, 4.1);
  ctx.quadraticCurveTo(-8, 4, -24, 12);
  ctx.closePath();
  ctx.fill();

  // Scarf band.
  ctx.strokeStyle = '#F4565D';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 23, -0.45, 0.75);
  ctx.stroke();

  // Backpack pockets.
  roundRectPath(ctx, 4, -21, 19, 15, 5);
  ctx.fillStyle = '#FFD15C';
  ctx.fill();
  ctx.strokeStyle = '#13152F';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  fillCircle(ctx, -11, 13, 5, '#202447');
  ctx.restore();
}

function drawRunner(
  ctx: CanvasRenderingContext2D,
  view: View,
  eng: RunnerEngine,
  time: number,
  camX: number,
): void {
  const p = eng.player;
  const u = view.laneSpan / 150;
  const support = supportHeightAt(eng);
  const feet = project(view, p.x, p.elev, 0, camX);
  const shadowP = project(view, p.x, support, 0, camX);
  const air = Math.max(0, p.elev - support);

  // Ground shadow.
  const shrink = clamp(1 - air * 0.2, 0.5, 1);
  const shAlpha = clamp(0.36 - air * 0.07, 0.12, 0.36);
  ctx.save();
  ctx.translate(shadowP.x, shadowP.y);
  ctx.scale(1, 0.34);
  const sg = ctx.createRadialGradient(0, 0, 4 * u, 0, 0, 54 * u * shrink);
  sg.addColorStop(0, rgba('#050614', shAlpha));
  sg.addColorStop(0.65, rgba('#050614', shAlpha * 0.7));
  sg.addColorStop(1, rgba('#050614', 0));
  fillCircle(ctx, 0, 0, 54 * u * shrink, sg);
  ctx.restore();

  // Body.
  ctx.save();
  ctx.translate(feet.x, feet.y);
  if (p.invuln > 0) ctx.globalAlpha = 0.58 + 0.32 * Math.sin(time * 42);
  ctx.save();
  ctx.scale(u, u);
  if (p.sliding) {
    drawRoll(ctx, p.runPhase * 0.85 + time * 2.2);
  } else {
    ctx.rotate((p.lane - p.x) * 0.26);
    drawRunnerBody(ctx, p.runPhase, time, air > 0.08);
  }
  ctx.restore();
  ctx.restore();

  const chest = project(view, p.x, p.elev + 0.62, 0, camX);

  // Bubble shield.
  if (p.shield) {
    const r = 88 * u;
    const bg = ctx.createRadialGradient(chest.x, chest.y, r * 0.3, chest.x, chest.y, r);
    bg.addColorStop(0, 'rgba(100, 210, 255, 0.02)');
    bg.addColorStop(0.72, 'rgba(80, 190, 255, 0.14)');
    bg.addColorStop(1, 'rgba(140, 230, 255, 0.42)');
    fillCircle(ctx, chest.x, chest.y, r, bg);
    ctx.strokeStyle = rgba('#A9EBFF', 0.9);
    ctx.lineWidth = Math.max(2, 3.4 * u);
    ctx.beginPath();
    ctx.arc(chest.x, chest.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = rgba('#FFFFFF', 0.6);
    ctx.lineWidth = Math.max(1.5, 2.2 * u);
    ctx.beginPath();
    ctx.arc(chest.x, chest.y, r * 0.86, -2.5, -1.55);
    ctx.stroke();
  }

  // Magnet orbits.
  if (p.magnet > 0) {
    ctx.save();
    ctx.translate(chest.x, chest.y + 8 * u);
    for (let i = 0; i < 2; i++) {
      ctx.save();
      ctx.rotate(0.35 + i * 1.35 + time * 2.2 * (i === 0 ? 1 : -1));
      ctx.strokeStyle = rgba('#FF6270', 0.55);
      ctx.lineWidth = Math.max(2, 3 * u);
      ctx.beginPath();
      ctx.ellipse(0, 0, 98 * u, 32 * u, 0, 0, Math.PI * 2);
      ctx.stroke();
      for (let j = 0; j < 3; j++) {
        const th = time * 3 + j * 2.1 + i * 1.4;
        fillCircle(ctx, Math.cos(th) * 98 * u, Math.sin(th) * 32 * u, 4.5 * u, '#FFD24A');
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // Double-score sparkles.
  if (p.double > 0) {
    for (let i = 0; i < 6; i++) {
      const th = time * 1.6 + (i * Math.PI) / 3;
      const sx = chest.x + Math.cos(th) * 76 * u;
      const sy = chest.y - 14 * u + Math.sin(th) * 46 * u;
      drawStar(ctx, sx, sy, 6.5 * u, 2.8 * u, th, rgba('#FFE08A', 0.9));
    }
  }
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outer: number,
  inner: number,
  rot: number,
  fill: string,
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / 4;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// ------------------------------------------------------------------ effects + overlays

function drawFx(ctx: CanvasRenderingContext2D, fx: FxSystem): void {
  for (const r of fx.rings) {
    const k = 1 - r.life / r.maxLife;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.9;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = Math.max(1, r.width * (1 - k * 0.6));
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, Math.max(0.1, r.r), Math.max(0.1, r.r * r.squash), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const p of fx.particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = Math.sqrt(alpha);
    ctx.fillStyle = p.color;
    if (p.shape === 'star') {
      drawStar(ctx, p.x, p.y, p.size * 1.7, p.size * 0.65, p.rot, p.color);
    } else if (p.shape === 'streak') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.fillRect(-p.size * 2.2, -p.size * 0.35, p.size * 4.4, p.size * 0.7);
      ctx.restore();
    } else if (p.shape === 'square') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillRect(-p.size, -p.size, p.size * 2, p.size * 2);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.2, p.size), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  for (const t of fx.texts) {
    const alpha = clamp((t.life / t.maxLife) * 1.6, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    const fs = Math.max(13, Math.round(t.size));
    ctx.font = `${fs}px "Lilita One", "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, fs * 0.22);
    ctx.strokeStyle = 'rgba(10, 12, 34, 0.92)';
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
    ctx.restore();
  }
}

function drawOverlays(
  ctx: CanvasRenderingContext2D,
  view: View,
  eng: RunnerEngine,
  fx: FxSystem,
  time: number,
  t: number,
): void {
  const { w, h, horizonY, baseDepth, cx } = view;

  // Speed streaks once the run gets fast.
  if (eng.mode === 'run' && eng.speed > 18) {
    const intensity = clamp((eng.speed - 18) / 9, 0, 1);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const f = (i * 0.173 + time * (1.5 + intensity)) % 1;
      const x = cx + side * (w * 0.2 + ((i * 7) % 5) * w * 0.06);
      const y = horizonY + baseDepth * (0.15 + f * 1.05);
      const len = (26 + 90 * intensity) * (0.4 + f);
      ctx.globalAlpha = (0.08 + 0.2 * intensity) * (1 - f * 0.4);
      ctx.strokeStyle = '#FFF1D6';
      ctx.lineWidth = 1.2 + 2 * intensity;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - (x - cx) * 0.12, y - len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Gold shimmer at the screen edges while double score is active.
  const p = eng.player;
  if (p.double > 0) {
    const a = 0.1 + 0.05 * Math.sin(time * 6);
    const edge = ctx.createLinearGradient(0, 0, 0, h);
    edge.addColorStop(0, rgba('#FFD35E', a));
    edge.addColorStop(0.25, rgba('#FFD35E', 0));
    edge.addColorStop(0.78, rgba('#FFD35E', 0));
    edge.addColorStop(1, rgba('#FFD35E', a));
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  }

  // Vignette.
  const vg = ctx.createRadialGradient(w * 0.5, h * 0.55, Math.min(w, h) * 0.38, w * 0.5, h * 0.55, Math.max(w, h) * 0.78);
  vg.addColorStop(0, 'rgba(4, 5, 18, 0)');
  vg.addColorStop(1, `rgba(4, 5, 18, ${0.48 + 0.16 * t})`);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // Event flash.
  if (fx.flash > 0.005) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.65, fx.flash * 0.65);
    ctx.fillStyle = fx.flashColor;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

// ------------------------------------------------------------------ entry point

export function renderGame(
  ctx: CanvasRenderingContext2D,
  view: View,
  engine: RunnerEngine,
  fx: FxSystem,
  time: number,
): void {
  const { w, h } = view;
  const t = clamp(engine.distance / 1800, 0, 1);
  const p = engine.player;
  const camX = engine.mode === 'attract' ? 0 : p.x * 0.16;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  drawSky(ctx, view, time, t, camX);
  drawSkyline(ctx, view, t, camX);

  ctx.save();
  if (fx.shake > 0.2 && !fx.reduced) {
    ctx.translate((Math.random() * 2 - 1) * fx.shake, (Math.random() * 2 - 1) * fx.shake * 0.7);
  }

  drawGround(ctx, view, engine, t, camX);
  drawWalls(ctx, view, engine, t, camX);
  drawLamps(ctx, view, engine, t, camX);

  // Painter's algorithm: far objects first, then the runner, then close objects.
  type Item = { key: number; draw: () => void };
  const far: Item[] = [];
  const near: Item[] = [];

  for (const o of engine.obstacles) {
    const rel = o.wz - engine.distance;
    if (o.kind === 'train') {
      if (rel + o.length > -1.58 && rel < 90) {
        far.push({ key: rel, draw: () => drawTrain(ctx, view, engine, camX, o, time) });
      }
    } else {
      if (o.broken || rel > 92 || rel < -1.55) continue;
      const draw = o.kind === 'low' ? () => drawBarrier(ctx, view, engine, camX, o) : () => drawGate(ctx, view, engine, camX, o);
      if (rel > HIT_Z) far.push({ key: rel, draw });
      else near.push({ key: rel, draw });
    }
  }

  for (const b of engine.pickups) {
    if (b.collected) continue;
    const rel = b.wz - engine.distance;
    if (rel > 90 || rel < -1.55) continue;
    const draw = () => drawPickup(ctx, view, engine, camX, b, time);
    if (rel > HIT_Z) far.push({ key: rel, draw });
    else near.push({ key: rel, draw });
  }

  far.sort((a, b) => b.key - a.key);
  near.sort((a, b) => b.key - a.key);
  for (const item of far) item.draw();

  drawRunner(ctx, view, engine, time, camX);

  for (const item of near) item.draw();
  drawFx(ctx, fx);

  ctx.restore();

  drawOverlays(ctx, view, engine, fx, time, t);
  ctx.restore();
}
