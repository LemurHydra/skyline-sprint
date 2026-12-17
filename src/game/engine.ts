export type Lane = -1 | 0 | 1;
export type ObstacleKind = 'low' | 'gate' | 'train';
export type PowerType = 'shield' | 'magnet' | 'double';
export type Mode = 'attract' | 'run' | 'over';

export interface Obstacle {
  id: number;
  kind: ObstacleKind;
  lane: Lane;
  /** Absolute world position of the front edge. */
  wz: number;
  length: number;
  colorIdx: number;
  /** True after the front plane has crossed the runner. */
  passed: boolean;
  /** True after the shield absorbed this obstacle. */
  broken: boolean;
}

export interface Pickup {
  id: number;
  kind: 'coin' | 'power';
  lane: number;
  wz: number;
  y: number;
  power?: PowerType;
  collected: boolean;
  pulled: boolean;
}

export interface PlayerState {
  lane: Lane;
  x: number;
  elev: number;
  vy: number;
  grounded: boolean;
  sliding: boolean;
  slideTimer: number;
  slideQueued: boolean;
  runPhase: number;
  shield: boolean;
  magnet: number;
  double: number;
  invuln: number;
  onTrain: boolean;
}

export type GameEvent =
  | { type: 'lane'; dir: number }
  | { type: 'jump' }
  | { type: 'roll' }
  | { type: 'land'; hard: boolean }
  | { type: 'coin'; total: number }
  | { type: 'power'; power: PowerType }
  | { type: 'shieldSave' }
  | { type: 'crash' }
  | { type: 'gameover'; score: number; coins: number; distance: number };

export const HIT_Z = 0.35;
export const TRAIN_H = 1.75;

const BASE_SPEED = 13;
const MAX_SPEED = 27;
const SPEED_PER_M = 0.0086;
const LANE_TIME = 0.125;
const JUMP_V = 9;
const GRAVITY = 26;
const SLIDE_TIME = 0.68;
const CLEAR_LOW = 0.42;
const CLEAR_TRAIN = 1.02;
const SPAWN_AHEAD = 115;
const POWER_TIME = 9;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createPlayer(): PlayerState {
  return {
    lane: 0,
    x: 0,
    elev: 0,
    vy: 0,
    grounded: true,
    sliding: false,
    slideTimer: 0,
    slideQueued: false,
    runPhase: 0,
    shield: false,
    magnet: 0,
    double: 0,
    invuln: 0,
    onTrain: false,
  };
}

/**
 * Pure game logic for Skyline Sprint. No DOM access, so it can be tested in Node.
 *
 * World: the player stands at z = 0 and the world scrolls toward them.
 * Objects store an absolute position (wz); the view position is wz - distance.
 */
export class RunnerEngine {
  mode: Mode = 'run';
  time = 0;
  runTime = 0;
  distance = 0;
  speed = BASE_SPEED;
  score = 0;
  coins = 0;
  player: PlayerState = createPlayer();
  obstacles: Obstacle[] = [];
  pickups: Pickup[] = [];
  autoSpawn = true;

  private rng: () => number;
  private nextId = 1;
  private nextRowWz = 50;
  private laneBusyUntil: [number, number, number] = [0, 0, 0];
  private nextPowerupWz = 240;
  private nextDecoWz = 18;
  private nextDecor = 0;
  private pending: GameEvent[] = [];

  constructor(opts: { seed?: number; attract?: boolean } = {}) {
    this.rng = mulberry32((opts.seed ?? Date.now()) >>> 0);
    if (opts.attract) {
      this.mode = 'attract';
      this.speed = 9;
      this.initAttract();
    } else {
      this.reset();
    }
  }

  start(seed?: number): void {
    if (seed !== undefined) this.rng = mulberry32(seed >>> 0);
    this.reset();
  }

  private reset(): void {
    this.mode = 'run';
    this.time = 0;
    this.runTime = 0;
    this.distance = 0;
    this.speed = BASE_SPEED;
    this.score = 0;
    this.coins = 0;
    this.player = createPlayer();
    this.obstacles = [];
    this.pickups = [];
    this.pending = [];
    this.nextId = 1;
    this.nextRowWz = 50;
    this.laneBusyUntil = [0, 0, 0];
    this.nextPowerupWz = 240;
    this.nextDecoWz = 18;
    this.nextDecor = 0;
    this.autoSpawn = true;
    this.generateAhead();
  }

  private initAttract(): void {
    this.obstacles = [];
    this.pickups = [];
    this.nextDecoWz = 18;
    this.nextDecor = 0;
    while (this.nextDecoWz < this.distance + SPAWN_AHEAD) {
      this.addDecoCoins();
    }
  }

  // ---------------------------------------------------------------- input

  moveLane(dir: -1 | 1): void {
    if (this.mode !== 'run') return;
    const lane = Math.max(-1, Math.min(1, this.player.lane + dir)) as Lane;
    if (lane === this.player.lane) return;
    this.player.lane = lane;
    this.pending.push({ type: 'lane', dir });
  }

  jump(): void {
    if (this.mode !== 'run') return;
    const p = this.player;
    if (!p.grounded) return;
    p.vy = JUMP_V;
    p.grounded = false;
    p.sliding = false;
    p.slideTimer = 0;
    p.slideQueued = false;
    this.pending.push({ type: 'jump' });
  }

  slide(): void {
    if (this.mode !== 'run') return;
    const p = this.player;
    if (p.grounded) {
      if (p.sliding) {
        p.slideTimer = SLIDE_TIME;
        return;
      }
      p.sliding = true;
      p.slideTimer = SLIDE_TIME;
      p.slideQueued = false;
    } else {
      // Fast fall, then roll on landing.
      p.vy = Math.min(p.vy, -17);
      p.slideQueued = true;
    }
    this.pending.push({ type: 'roll' });
  }

  // ---------------------------------------------------------------- update

  update(dt: number): GameEvent[] {
    dt = Math.max(0, Math.min(0.05, dt));
    if (this.mode === 'attract') {
      this.updateAttract(dt);
      return [];
    }
    if (this.mode !== 'run') return [];

    const events = this.pending;
    this.pending = [];
    this.time += dt;
    this.runTime += dt;

    const prevDistance = this.distance;
    this.distance += this.speed * dt;
    this.speed = Math.min(
      MAX_SPEED,
      BASE_SPEED + Math.min(MAX_SPEED - BASE_SPEED, this.distance * SPEED_PER_M),
    );

    const p = this.player;
    const mult = p.double > 0 ? 2 : 1;
    this.score += (this.distance - prevDistance) * mult;

    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.magnet > 0) p.magnet = Math.max(0, p.magnet - dt);
    if (p.double > 0) p.double = Math.max(0, p.double - dt);

    // Slide the runner toward the chosen track.
    const diff = p.lane - p.x;
    const maxStep = dt / LANE_TIME;
    if (Math.abs(diff) <= maxStep) p.x = p.lane;
    else p.x += Math.sign(diff) * maxStep;

    // Obstacles crossing the runner's plane.
    for (const o of this.obstacles) {
      const rel = o.wz - this.distance;
      const prevRel = o.wz - prevDistance;
      if (o.passed || prevRel <= HIT_Z || rel > HIT_Z) continue;

      if (o.kind === 'train') {
        if (Math.abs(o.lane - p.lane) < 0.5) {
          if (p.elev >= CLEAR_TRAIN) {
            // Land on the roof.
            p.elev = TRAIN_H;
            p.vy = 0;
            p.grounded = true;
            p.onTrain = true;
            p.sliding = false;
            p.slideTimer = 0;
            p.slideQueued = false;
            events.push({ type: 'land', hard: false });
          } else if (p.invuln > 0) {
            p.elev = TRAIN_H;
            p.vy = 0;
            p.grounded = true;
            p.onTrain = true;
          } else if (this.crash(o, events)) {
            p.elev = TRAIN_H;
            p.vy = 0;
            p.grounded = true;
            p.onTrain = true;
            p.sliding = false;
            p.slideTimer = 0;
            p.slideQueued = false;
          } else {
            return events;
          }
        }
      } else if (o.kind === 'low') {
        if (Math.abs(o.lane - p.lane) < 0.5 && p.elev <= CLEAR_LOW) {
          if (!this.crash(o, events)) return events;
        }
      } else {
        // Overhead gate: only a grounded roll gets under it.
        const safe = p.sliding && p.slideTimer > 0 && p.elev < 0.35;
        if (Math.abs(o.lane - p.lane) < 0.5 && !safe) {
          if (!this.crash(o, events)) return events;
        }
      }
      o.passed = true;
    }

    // A train can also be hit from the side after a late lane change.
    const covering = this.trainAt(p.lane);
    if (covering && p.elev < TRAIN_H * 0.86) {
      if (p.invuln > 0) {
        p.elev = TRAIN_H;
        p.vy = 0;
        p.grounded = true;
        p.onTrain = true;
        covering.passed = true;
      } else if (this.crash(covering, events)) {
        covering.passed = true;
        p.elev = TRAIN_H;
        p.vy = 0;
        p.grounded = true;
        p.onTrain = true;
        p.sliding = false;
        p.slideTimer = 0;
        p.slideQueued = false;
      } else {
        return events;
      }
    }

    // Pickups.
    for (const b of this.pickups) {
      if (b.collected) continue;
      let rel = b.wz - this.distance;

      if (
        p.magnet > 0 &&
        b.kind === 'coin' &&
        Math.abs(b.lane - p.x) < 1.55 &&
        rel < 10 &&
        rel > HIT_Z
      ) {
        b.pulled = true;
      }

      if (b.pulled && p.magnet > 0) {
        const pull = Math.min(Math.max(0, rel - 0.1), 18 * dt);
        b.wz -= pull;
        b.lane += (p.x - b.lane) * Math.min(1, 9 * dt);
        b.y += (p.elev + 0.55 - b.y) * Math.min(1, 6 * dt);
        rel = b.wz - this.distance;
        if (rel <= HIT_Z + 0.25) this.collect(b, events, mult);
        continue;
      }

      const prevRel = b.wz - prevDistance;
      if (prevRel > HIT_Z && rel <= HIT_Z) {
        const laneMatch = Math.abs(b.lane - p.lane) < 0.5;
        const chest = p.elev + 0.55;
        if (b.kind === 'coin') {
          if (laneMatch && Math.abs(b.y - chest) < 0.8) this.collect(b, events, mult);
        } else if (laneMatch && Math.abs(b.y - chest) < 1.0) {
          this.collect(b, events, mult);
        }
      }
    }

    // Vertical physics. Ground level is the roof of a train, or the track.
    const groundH = this.trainAt(p.lane) ? TRAIN_H : 0;

    if (groundH > 0 && p.elev < TRAIN_H * 0.86) {
      // Safety net: never leave the runner inside a train.
      p.elev = TRAIN_H;
      p.vy = 0;
      p.grounded = true;
    }

    if (p.grounded && p.elev > groundH + 0.02) {
      // A train roof just ended under the runner.
      p.grounded = false;
      p.vy = 0;
    }

    if (!p.grounded) {
      p.vy -= GRAVITY * dt;
      p.elev += p.vy * dt;
      if (p.elev <= groundH) {
        const impact = p.vy;
        p.elev = groundH;
        p.vy = 0;
        p.grounded = true;
        events.push({ type: 'land', hard: impact < -11 });
        if (p.slideQueued) {
          p.slideQueued = false;
          if (groundH < 0.01) {
            p.sliding = true;
            p.slideTimer = SLIDE_TIME;
          }
        }
      }
    } else {
      p.elev = groundH;
    }

    p.onTrain = groundH > 0 && Math.abs(p.elev - groundH) < 0.05;

    if (p.sliding) {
      p.slideTimer -= dt;
      if (p.slideTimer <= 0) {
        p.sliding = false;
        p.slideTimer = 0;
      }
    }

    if (p.slideQueued && p.grounded && groundH < 0.01 && !p.sliding) {
      p.sliding = true;
      p.slideTimer = SLIDE_TIME;
      p.slideQueued = false;
    }

    p.runPhase += dt * (p.onTrain ? 13 : 10.5 + this.speed * 0.12);

    this.generateAhead();
    this.cleanup();
    return events;
  }

  private updateAttract(dt: number): void {
    this.time += dt;
    this.distance += 9 * dt;
    const p = this.player;
    p.lane = 0;
    p.x += (0 - p.x) * Math.min(1, dt * 5);
    p.elev = 0;
    p.grounded = true;
    p.runPhase += dt * 11;
    while (this.nextDecoWz < this.distance + SPAWN_AHEAD) {
      this.addDecoCoins();
    }
    this.cleanup();
  }

  // ---------------------------------------------------------------- helpers

  /** Highest train covering the runner's plane in a lane, if any. */
  private trainAt(lane: Lane): Obstacle | null {
    for (const o of this.obstacles) {
      if (o.kind !== 'train' || o.lane !== lane) continue;
      const relFront = o.wz - this.distance;
      const relRear = relFront + o.length;
      if (relFront <= HIT_Z && relRear >= -0.25) return o;
    }
    return null;
  }

  private crash(o: Obstacle, events: GameEvent[]): boolean {
    const p = this.player;
    if (p.invuln > 0) return true;
    if (p.shield) {
      p.shield = false;
      p.invuln = 1.8;
      if (o.kind !== 'train') o.broken = true;
      events.push({ type: 'shieldSave' });
      return true;
    }
    this.mode = 'over';
    events.push({ type: 'crash' });
    events.push({
      type: 'gameover',
      score: Math.floor(this.score),
      coins: this.coins,
      distance: Math.floor(this.distance),
    });
    return false;
  }

  private collect(b: Pickup, events: GameEvent[], mult: number): void {
    if (b.collected) return;
    b.collected = true;
    if (b.kind === 'coin') {
      this.coins += 1;
      this.score += 10 * mult;
      events.push({ type: 'coin', total: this.coins });
      return;
    }
    const power = b.power ?? 'shield';
    const p = this.player;
    if (power === 'shield') p.shield = true;
    else if (power === 'magnet') p.magnet = Math.max(p.magnet, POWER_TIME);
    else p.double = Math.max(p.double, POWER_TIME);
    this.score += 25 * mult;
    events.push({ type: 'power', power });
  }

  private addCoinLine(
    lane: number,
    startWz: number,
    count: number,
    spacing: number,
    baseY: number,
    arc: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0;
      this.pickups.push({
        id: this.nextId++,
        kind: 'coin',
        lane,
        wz: startWz + i * spacing,
        y: baseY + arc * Math.sin(Math.PI * t),
        collected: false,
        pulled: false,
      });
    }
  }

  private addGroundCoinRun(lane: Lane, z: number): void {
    const count = 5 + Math.floor(this.rng() * 3);
    const spacing = 1.5;
    this.addCoinLine(lane, z - ((count - 1) * spacing) / 2, count, spacing, 0.55, 0);
  }

  private addDecoCoins(): void {
    const lanes: Lane[] = [0, 0, 1, 0, -1, 1, 0, -1, 1, 0, -1, 0];
    const lane = lanes[this.nextDecor % lanes.length];
    this.addCoinLine(lane, this.nextDecoWz, 6, 1.6, 0.55, 0);
    this.nextDecor++;
    this.nextDecoWz += 24 + this.rng() * 10;
  }

  private cleanup(): void {
    this.obstacles = this.obstacles.filter((o) => o.wz + o.length > this.distance - 4);
    this.pickups = this.pickups.filter((b) => !b.collected && b.wz > this.distance - 3);
  }

  // ---------------------------------------------------------------- level building

  private generateAhead(): void {
    if (!this.autoSpawn) return;
    while (this.nextRowWz < this.distance + SPAWN_AHEAD) {
      this.spawnRow(this.nextRowWz);
      const earlySlow = this.nextRowWz < 90 ? 1.08 : 1;
      const gap = this.speed * (0.62 + this.rng() * 0.3) * earlySlow;
      this.nextRowWz += gap;
    }
  }

  private spawnRow(z: number): void {
    const r = this.rng;
    const early = z < 70;
    const d = Math.min(1, Math.max(0, (z - 70) / 1400));
    const lanes: Lane[] = [-1, 0, 1];
    const free = lanes.filter((l) => this.laneBusyUntil[l + 1] <= z + 0.01);
    // There is always at least one free lane; keep one clear lane per row.
    const safe: Lane = free.length > 0 ? free[Math.floor(r() * free.length)] : 0;

    const roll = r();
    const trainChance = early ? 0 : 0.3 + 0.16 * d;
    const obstacleChance = early ? 0 : 0.72;

    if (roll < trainChance && free.length >= 2) {
      const others = free.filter((l) => l !== safe);
      for (let i = others.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [others[i], others[j]] = [others[j], others[i]];
      }
      const wantTwo = others.length >= 2 && r() < 0.32 + 0.32 * d;
      const count = wantTwo ? 2 : 1;
      let firstTrain: Obstacle | null = null;

      for (let i = 0; i < count && others.length > 0; i++) {
        const idx = Math.floor(r() * others.length);
        const lane = others.splice(idx, 1)[0];
        const baseLen = this.speed * (0.8 + r() * 0.55);
        const extra = r() < 0.22 + 0.3 * d ? this.speed * 0.55 : 0;
        const length = Math.max(9, Math.min(30, baseLen + extra));
        const train: Obstacle = {
          id: this.nextId++,
          kind: 'train',
          lane,
          wz: z,
          length,
          colorIdx: Math.floor(r() * 4),
          passed: false,
          broken: false,
        };
        this.obstacles.push(train);
        this.laneBusyUntil[lane + 1] = z + length;
        if (!firstTrain) firstTrain = train;
      }

      if (firstTrain && r() < 0.74) {
        const countCoins = Math.max(3, Math.min(9, Math.floor((firstTrain.length - 2.8) / 1.5)));
        this.addCoinLine(
          firstTrain.lane,
          z + 1.9,
          countCoins,
          1.5,
          TRAIN_H + 0.55,
          0,
        );
      } else if (r() < 0.72) {
        this.addGroundCoinRun(safe, z);
      }
    } else if (roll < trainChance + obstacleChance && free.length >= 2) {
      const blockable = free.filter((l) => l !== safe);
      for (let i = blockable.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [blockable[i], blockable[j]] = [blockable[j], blockable[i]];
      }
      const gateChance = 0.35 + 0.15 * d;
      const fillChance = 0.55 + 0.38 * d;
      const row: Obstacle[] = [];
      for (const lane of blockable) {
        if (r() > fillChance) continue;
        row.push({
          id: this.nextId++,
          kind: r() < gateChance ? 'gate' : 'low',
          lane,
          wz: z,
          length: 0,
          colorIdx: 0,
          passed: false,
          broken: false,
        });
      }
      this.obstacles.push(...row);

      const low = row.find((o) => o.kind === 'low');
      if (low && r() < 0.55) {
        // A coin arc rewards a well-timed jump.
        this.addCoinLine(low.lane, z - 3.2, 5, 1.6, 0.6, 0.95);
      } else if (r() < 0.82) {
        this.addGroundCoinRun(safe, z);
      }
    } else if (r() < 0.85) {
      this.addGroundCoinRun(safe, z);
    }

    // One power-up on the clear lane between this row and the next one.
    if (!early && z >= this.nextPowerupWz) {
      const powers: PowerType[] = ['shield', 'magnet', 'double'];
      this.pickups.push({
        id: this.nextId++,
        kind: 'power',
        lane: safe,
        wz: z + this.speed * 0.8 * 0.48,
        y: 0.72,
        power: powers[Math.floor(r() * powers.length)],
        collected: false,
        pulled: false,
      });
      this.nextPowerupWz = z + 240 + r() * 150;
    }
  }
}
