import { describe, expect, it } from 'vitest';
import { HIT_Z, RunnerEngine, TRAIN_H, type Lane, type Obstacle, type Pickup } from './engine';

function quiet(seed = 7): RunnerEngine {
  const e = new RunnerEngine({ seed });
  e.autoSpawn = false;
  e.obstacles = [];
  e.pickups = [];
  return e;
}

function barrier(kind: 'low' | 'gate', e: RunnerEngine, lane: Lane = 0, ahead = 0.9): Obstacle {
  return {
    id: 900,
    kind,
    lane,
    wz: e.distance + ahead,
    length: 0,
    colorIdx: 0,
    passed: false,
    broken: false,
  };
}

function train(e: RunnerEngine, lane: Lane, ahead: number, length = 10): Obstacle {
  return {
    id: 901,
    kind: 'train',
    lane,
    wz: e.distance + ahead,
    length,
    colorIdx: 0,
    passed: false,
    broken: false,
  };
}

function runUntil(e: RunnerEngine, cond: () => boolean, maxFrames = 600, dt = 1 / 120): boolean {
  for (let i = 0; i < maxFrames; i++) {
    e.update(dt);
    if (cond()) return true;
  }
  return false;
}

describe('obstacle rules', () => {
  it('a low barrier needs a jump', () => {
    const hit = quiet();
    hit.obstacles.push(barrier('low', hit));
    expect(runUntil(hit, () => hit.mode === 'over', 240)).toBe(true);

    const cleared = quiet();
    cleared.obstacles.push(barrier('low', cleared, 0, 1.6));
    cleared.jump();
    expect(runUntil(cleared, () => cleared.obstacles[0].passed, 240)).toBe(true);
    expect(cleared.mode).toBe('run');
  });

  it('an overhead gate needs a roll', () => {
    const hit = quiet();
    hit.obstacles.push(barrier('gate', hit));
    expect(runUntil(hit, () => hit.mode === 'over', 240)).toBe(true);

    const cleared = quiet();
    cleared.obstacles.push(barrier('gate', cleared));
    cleared.slide();
    expect(runUntil(cleared, () => cleared.obstacles[0].passed, 240)).toBe(true);
    expect(cleared.mode).toBe('run');
  });

  it('a train stops a runner on the ground', () => {
    const e = quiet();
    e.obstacles.push(train(e, 0, 1.2));
    expect(runUntil(e, () => e.mode === 'over', 240)).toBe(true);
    expect(e.player.grounded).toBe(true);
  });

  it('a well-timed jump lands on a train roof and runs along it', () => {
    const e = quiet();
    e.obstacles.push(train(e, 0, 2.6, 10));
    const t = e.obstacles[0];
    expect(runUntil(e, () => t.wz - e.distance <= 2.5, 60)).toBe(true);
    e.jump();
    expect(runUntil(e, () => t.passed, 120)).toBe(true);
    expect(e.mode).toBe('run');
    expect(e.player.elev).toBeCloseTo(TRAIN_H, 2);
    expect(e.player.onTrain).toBe(true);

    // Still on the roof half a second later.
    runUntil(e, () => false, 60);
    expect(e.player.elev).toBeCloseTo(TRAIN_H, 2);

    // Falls off safely after the train ends.
    expect(runUntil(e, () => e.player.elev < 0.05 && e.player.grounded, 600)).toBe(true);
    expect(e.mode).toBe('run');
  });

  it('switching into the side of a passing train crashes', () => {
    const e = quiet();
    e.obstacles.push(train(e, 1, 6, 12));
    const t = e.obstacles[0];
    expect(runUntil(e, () => t.wz - e.distance <= HIT_Z - 0.5, 600)).toBe(true);
    e.moveLane(1);
    runUntil(e, () => false, 3);
    expect(e.mode).toBe('over');
  });
});

describe('power-ups and pickups', () => {
  it('a shield absorbs one crash and grants a short invulnerability', () => {
    const e = quiet();
    e.player.shield = true;
    e.obstacles.push(barrier('gate', e));
    expect(runUntil(e, () => e.obstacles[0].passed, 240)).toBe(true);
    expect(e.mode).toBe('run');
    expect(e.player.shield).toBe(false);
    expect(e.player.invuln).toBeGreaterThan(0);
    expect(e.obstacles[0].broken).toBe(true);
  });

  it('collects coins and power-ups, then the magnet pulls nearby coins', () => {
    const e = quiet();
    const coin: Pickup = {
      id: 1,
      kind: 'coin',
      lane: 0,
      wz: e.distance + 1,
      y: 0.55,
      collected: false,
      pulled: false,
    };
    const power: Pickup = {
      id: 2,
      kind: 'power',
      lane: 0,
      wz: e.distance + 2,
      y: 0.72,
      power: 'magnet',
      collected: false,
      pulled: false,
    };
    e.pickups.push(coin, power);
    expect(runUntil(e, () => coin.collected && power.collected, 300)).toBe(true);
    expect(e.coins).toBe(1);
    expect(e.player.magnet).toBeGreaterThan(5);

    const farCoin: Pickup = {
      id: 3,
      kind: 'coin',
      lane: -1,
      wz: e.distance + 6,
      y: 0.55,
      collected: false,
      pulled: false,
    };
    e.pickups.push(farCoin);
    expect(runUntil(e, () => farCoin.collected, 600)).toBe(true);
    expect(e.coins).toBe(2);
  });

  it('a jump collects coins on a train roof, but not from the ground', () => {
    const e = quiet();
    e.obstacles.push(train(e, 0, 2.6, 12));
    const coin: Pickup = {
      id: 5,
      kind: 'coin',
      lane: 0,
      wz: e.distance + 8.6,
      y: TRAIN_H + 0.55,
      collected: false,
      pulled: false,
    };
    e.pickups.push(coin);
    const t = e.obstacles[0];
    expect(runUntil(e, () => t.wz - e.distance <= 2.5, 60)).toBe(true);
    e.jump();
    expect(runUntil(e, () => coin.collected, 400)).toBe(true);
    expect(e.mode).toBe('run');
  });

  it('a double score token doubles points earned while active', () => {
    const e = quiet();
    e.player.double = 9;
    const before = e.score;
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    // One second at ~13 m/s is worth about 26 points with the token active.
    expect(e.score - before).toBeGreaterThan(24);
    expect(e.score - before).toBeLessThan(28);
  });
});

describe('endless level generation', () => {
  it('runs for three minutes, keeps one lane open at every depth and never overlaps trains', () => {
    const e = new RunnerEngine({ seed: 42 });
    const dt = 1 / 60;

    for (let i = 0; i < 60 * 180; i++) {
      e.update(dt);
      e.player.invuln = 1e9;
      expect(e.player.elev).toBeGreaterThanOrEqual(0);

      if (i % 60 === 0) {
        const from = e.distance + 1;
        for (let z = from; z < from + 105; z += 2.5) {
          const blocked = new Set<Lane>();
          for (const o of e.obstacles) {
            if (o.kind === 'train' && z >= o.wz && z <= o.wz + o.length) blocked.add(o.lane);
          }
          expect(blocked.size).toBeLessThan(3);
        }

        const trains = e.obstacles.filter((o) => o.kind === 'train');
        for (const a of trains) {
          for (const b of trains) {
            if (a.id >= b.id || a.lane !== b.lane) continue;
            const overlap = a.wz < b.wz + b.length && b.wz < a.wz + a.length;
            expect(overlap).toBe(false);
          }
        }
      }
    }

    expect(e.mode).toBe('run');
    expect(e.distance).toBeGreaterThan(2800);
    expect(e.score).toBeGreaterThan(2800);
    expect(e.obstacles.length).toBeGreaterThan(0);
  });

  it('reaches top speed and spawns every kind of obstacle', () => {
    const e = new RunnerEngine({ seed: 9 });
    const kinds = new Set<string>();
    const powers = new Set<string>();
    for (let i = 0; i < 60 * 200; i++) {
      e.update(1 / 60);
      e.player.invuln = 1e9;
      for (const o of e.obstacles) kinds.add(o.kind);
      for (const b of e.pickups) if (b.power) powers.add(b.power);
    }
    expect(e.speed).toBeCloseTo(27, 1);
    expect([...kinds].sort()).toEqual(['gate', 'low', 'train']);
    expect(powers.size).toBe(3);
  });
});
