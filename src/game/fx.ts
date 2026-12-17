import type { GameEvent, PowerType, RunnerEngine } from './engine';
import { HIT_Z, TRAIN_H } from './engine';
import { project, type View } from './view';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  shape: 'circle' | 'square' | 'streak' | 'star';
  rot: number;
  vr: number;
}

export interface Ring {
  x: number;
  y: number;
  r: number;
  vr: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
  squash: number;
}

export interface FloatText {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
  size: number;
}

const POWER_COLOR: Record<PowerType, string> = {
  shield: '#41C4FF',
  magnet: '#FF6270',
  double: '#BC8AFF',
};

const POWER_TEXT: Record<PowerType, string> = {
  shield: 'Bubble shield!',
  magnet: 'Coin magnet!',
  double: 'Double score!',
};

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Visual effects live in screen space and are driven by engine events. */
export class FxSystem {
  particles: Particle[] = [];
  rings: Ring[] = [];
  texts: FloatText[] = [];
  shake = 0;
  flash = 0;
  flashColor = '#ffffff';
  time = 0;
  reduced = false;
  private rnd = mulberry(1337);

  clear(): void {
    this.particles = [];
    this.rings = [];
    this.texts = [];
    this.shake = 0;
    this.flash = 0;
  }

  private r(a = 1, b = 0): number {
    return b + this.rnd() * (a - b);
  }

  private spawn(
    x: number,
    y: number,
    color: string,
    count: number,
    speed: number,
    life: number,
    size: number,
    gravity = 360,
    shape: Particle['shape'] = 'circle',
  ): void {
    const n = this.reduced ? Math.ceil(count * 0.4) : count;
    for (let i = 0; i < n; i++) {
      const ang = this.r(Math.PI * 2);
      const sp = speed * this.r(1, 0.3);
      const l = life * this.r(1, 0.55);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - speed * 0.25,
        life: l,
        maxLife: l,
        size: size * this.r(1, 0.5),
        color,
        gravity,
        shape,
        rot: this.r(Math.PI * 2),
        vr: this.r(8, -8),
      });
    }
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 320);
  }

  private ring(
    x: number,
    y: number,
    color: string,
    startR: number,
    endR: number,
    life: number,
    width: number,
    squash = 0.45,
  ): void {
    this.rings.push({
      x,
      y,
      r: startR,
      vr: (endR - startR) / life,
      life,
      maxLife: life,
      color,
      width,
      squash,
    });
  }

  private text(x: number, y: number, text: string, color: string, size: number): void {
    this.texts.push({
      x,
      y,
      vy: -62,
      life: 0.95,
      maxLife: 0.95,
      text,
      color,
      size,
    });
  }

  update(dt: number): void {
    this.time += dt;
    const step = Math.min(dt, 0.05);
    for (const p of this.particles) {
      p.life -= step;
      p.vy += p.gravity * step;
      p.vx *= 1 - 1.6 * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rot += p.vr * step;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const r of this.rings) {
      r.life -= step;
      r.r += r.vr * step;
    }
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const t of this.texts) {
      t.life -= step;
      t.y += t.vy * step;
      t.vy *= 1 - 1.4 * step;
    }
    this.texts = this.texts.filter((t) => t.life > 0);
    this.shake = Math.max(0, this.shake - step * (14 + this.shake * 5));
    this.flash = Math.max(0, this.flash - step * 2.2);
  }

  handle(events: GameEvent[], engine: RunnerEngine, view: View): void {
    const p = engine.player;
    const camX = p.x * 0.16;
    const feet = project(view, p.x, p.elev, 0, camX);
    const chest = project(view, p.x, p.elev + 0.62, 0, camX);
    const u = view.laneSpan / 150;

    // Height of whatever is directly under the runner (track or train roof).
    let support = 0;
    for (const o of engine.obstacles) {
      if (o.kind !== 'train' || o.lane !== p.lane) continue;
      const front = o.wz - engine.distance;
      if (front <= HIT_Z && front + o.length >= -0.25) support = TRAIN_H;
    }
    const ground = project(view, p.x, support, 0, camX);

    for (const ev of events) {
      switch (ev.type) {
        case 'lane': {
          const dir = ev.dir > 0 ? -1 : 1;
          this.spawn(feet.x - dir * 26 * u, ground.y, '#FFF0D2', 6, 150 * u, 0.28, 4 * u, 260, 'streak');
          this.ring(ground.x, ground.y, 'rgba(255,240,210,0.55)', 14 * u, 44 * u, 0.25, 3 * u, 0.35);
          break;
        }
        case 'jump':
          this.spawn(ground.x, ground.y, '#FFE4C0', 8, 130 * u, 0.38, 5 * u, 140, 'circle');
          this.ring(ground.x, ground.y, 'rgba(255,228,190,0.5)', 12 * u, 50 * u, 0.3, 3.5 * u, 0.35);
          break;
        case 'roll':
          this.spawn(ground.x, ground.y - 6 * u, '#FFE4C0', 10, 190 * u, 0.36, 5 * u, 90, 'streak');
          break;
        case 'land': {
          const count = ev.hard ? 14 : 6;
          this.spawn(ground.x, ground.y, '#E7D3FF', count, (ev.hard ? 190 : 110) * u, 0.4, 5 * u, 110, 'circle');
          this.ring(ground.x, ground.y, 'rgba(235,215,255,0.55)', 16 * u, 64 * u, 0.32, 4 * u, 0.35);
          if (ev.hard) this.shake = Math.max(this.shake, 3);
          break;
        }
        case 'coin': {
          this.spawn(chest.x, chest.y, '#FFD24A', 5, 130 * u, 0.42, 4.5 * u, 160, 'star');
          this.spawn(chest.x, chest.y, '#FFF5CF', 2, 80 * u, 0.3, 3 * u, 100, 'circle');
          if (ev.total % 10 === 0) {
            this.text(chest.x, chest.y - 26 * u, `${ev.total} coins`, '#FFE08A', 24 * u);
          }
          break;
        }
        case 'power': {
          const color = POWER_COLOR[ev.power];
          this.spawn(chest.x, chest.y, color, 22, 260 * u, 0.62, 6 * u, 120, 'star');
          this.spawn(chest.x, chest.y, '#FFFFFF', 8, 170 * u, 0.45, 4 * u, 80, 'circle');
          this.ring(chest.x, chest.y, color, 20 * u, 150 * u, 0.55, 7 * u, 0.85);
          this.ring(chest.x, chest.y, '#FFFFFF', 12 * u, 100 * u, 0.42, 3 * u, 0.85);
          this.text(chest.x, chest.y - 54 * u, POWER_TEXT[ev.power], color, 27 * u);
          this.flash = Math.max(this.flash, 0.28);
          this.flashColor = color;
          break;
        }
        case 'shieldSave': {
          this.spawn(chest.x, chest.y, '#58CCFF', 24, 300 * u, 0.6, 6 * u, 140, 'circle');
          this.spawn(chest.x, chest.y, '#FFFFFF', 10, 180 * u, 0.45, 4 * u, 100, 'star');
          this.ring(chest.x, chest.y, '#58CCFF', 40 * u, 230 * u, 0.55, 10 * u, 0.8);
          this.ring(chest.x, chest.y, '#FFFFFF', 24 * u, 160 * u, 0.45, 4 * u, 0.8);
          this.text(chest.x, chest.y - 62 * u, 'Shield save!', '#9BE3FF', 29 * u);
          this.shake = Math.max(this.shake, 11);
          this.flash = Math.max(this.flash, 0.5);
          this.flashColor = '#8FDBFF';
          break;
        }
        case 'crash': {
          this.spawn(chest.x, chest.y, '#FF6B5D', 26, 330 * u, 0.72, 7 * u, 520, 'square');
          this.spawn(chest.x, chest.y, '#FFE08A', 14, 280 * u, 0.65, 6 * u, 480, 'star');
          this.spawn(chest.x, chest.y, '#FFF0D2', 12, 220 * u, 0.55, 5 * u, 420, 'circle');
          this.ring(chest.x, chest.y, '#FF8B78', 24 * u, 210 * u, 0.55, 11 * u, 0.75);
          this.shake = Math.max(this.shake, 19);
          this.flash = Math.max(this.flash, 0.7);
          this.flashColor = '#FFB09E';
          break;
        }
        case 'gameover':
          break;
      }
    }
  }
}
