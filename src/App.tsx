import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AudioSys } from './game/audio';
import { RunnerEngine, type GameEvent } from './game/engine';
import { FxSystem } from './game/fx';
import { renderGame } from './game/renderer';
import { computeView } from './game/view';

type Screen = 'menu' | 'playing' | 'paused' | 'over';

interface Hud {
  score: number;
  coins: number;
  distance: number;
  speed: number;
  shield: boolean;
  magnet: number;
  double: number;
}

interface Result {
  score: number;
  best: number;
  coins: number;
  distance: number;
  isBest: boolean;
}

const LS_BEST = 'skyline-sprint:best';
const LS_MUTED = 'skyline-sprint:muted';
const POWER_SECONDS = 9;

const EMPTY_HUD: Hud = {
  score: 0,
  coins: 0,
  distance: 0,
  speed: 0,
  shield: false,
  magnet: 0,
  double: 0,
};

const numberFormat = new Intl.NumberFormat('en-US');

function fmt(n: number): string {
  return numberFormat.format(Math.max(0, Math.floor(n)));
}

function loadBest(): number {
  try {
    const raw = window.localStorage.getItem(LS_BEST);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function loadMuted(): boolean {
  try {
    return window.localStorage.getItem(LS_MUTED) === '1';
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(LS_MUTED, muted ? '1' : '0');
  } catch {
    // Private mode can block storage; sound still works for this session.
  }
}

function makeSeed(): number {
  return ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function sameHud(a: Hud, b: Hud): boolean {
  return (
    a.score === b.score &&
    a.coins === b.coins &&
    a.distance === b.distance &&
    a.speed === b.speed &&
    a.shield === b.shield &&
    Math.abs(a.magnet - b.magnet) < 0.005 &&
    Math.abs(a.double - b.double) < 0.005
  );
}

// ------------------------------------------------------------------ small icons

function CoinIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#FFC247" stroke="#7A4A00" strokeWidth="2" />
      <circle cx="12" cy="12" r="6.4" fill="none" stroke="#FFE9A6" strokeWidth="1.8" />
      <path
        d="M12 8.2l1.15 2.33 2.57.37-1.86 1.81.44 2.56L12 14.06l-2.3 1.21.44-2.56-1.86-1.81 2.57-.37L12 8.2z"
        fill="#FFF3C9"
      />
    </svg>
  );
}

function PlayIcon({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.2v13.6a1 1 0 001.52.85l11-6.8a1 1 0 000-1.7l-11-6.8A1 1 0 008 5.2z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="5" width="4.4" height="14" rx="2" fill="currentColor" />
      <rect x="13.6" y="5" width="4.4" height="14" rx="2" fill="currentColor" />
    </svg>
  );
}

function SoundOnIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9.5h3.4L12 5.6v12.8L7.4 14.5H4a1 1 0 01-1-1v-3a1 1 0 011-1z" fill="currentColor" />
      <path d="M15.2 8.6a5 5 0 010 6.8M17.9 6a8.6 8.6 0 010 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SoundOffIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9.5h3.4L12 5.6v12.8L7.4 14.5H4a1 1 0 01-1-1v-3a1 1 0 011-1z" fill="currentColor" />
      <path d="M15.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function ArrowIcon({ dir }: { dir: 'left' | 'right' | 'up' | 'down' }) {
  const rotation = dir === 'left' ? -90 : dir === 'right' ? 90 : dir === 'down' ? 180 : 0;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: `rotate(${rotation}deg)` }}>
      <path d="M6 14.5l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ShieldMiniIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5l8 3.4v5.6c0 4.8-3.2 8.4-8 10-4.8-1.6-8-5.2-8-10V5.9l8-3.4z" fill="currentColor" />
    </svg>
  );
}

// ------------------------------------------------------------------ game component

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RunnerEngine | null>(null);
  if (!engineRef.current) engineRef.current = new RunnerEngine({ seed: 20241217, attract: true });
  const fxRef = useRef<FxSystem | null>(null);
  if (!fxRef.current) fxRef.current = new FxSystem();
  const audioRef = useRef<AudioSys | null>(null);
  if (!audioRef.current) audioRef.current = new AudioSys(loadMuted());

  const [best, setBest] = useState<number>(() => loadBest());
  const bestRef = useRef(best);
  const [muted, setMuted] = useState<boolean>(() => loadMuted());
  const [screen, setScreen] = useState<Screen>('menu');
  const screenRef = useRef<Screen>('menu');
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const lastHudRef = useRef<Hud>(EMPTY_HUD);
  const [result, setResult] = useState<Result | null>(null);
  const [hintOn, setHintOn] = useState(false);

  const sizeRef = useRef({ w: 0, h: 0 });
  const swipeRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const hintTimer = useRef<number | null>(null);

  const finishRun = useCallback((ev: Extract<GameEvent, { type: 'gameover' }>) => {
    if (screenRef.current !== 'playing') return;
    screenRef.current = 'over';

    const prevBest = bestRef.current;
    const isBest = ev.score > prevBest;
    const nextBest = Math.max(prevBest, ev.score);
    if (isBest) {
      bestRef.current = nextBest;
      setBest(nextBest);
      try {
        window.localStorage.setItem(LS_BEST, String(nextBest));
      } catch {
        // Storage can be unavailable in private browsing; the run still counts.
      }
    }

    const finalHud: Hud = {
      score: ev.score,
      coins: ev.coins,
      distance: ev.distance,
      speed: 0,
      shield: false,
      magnet: 0,
      double: 0,
    };
    lastHudRef.current = finalHud;
    setHud(finalHud);
    setResult({ score: ev.score, best: nextBest, coins: ev.coins, distance: ev.distance, isBest });
    setHintOn(false);
    setScreen('over');
    window.setTimeout(() => audioRef.current?.play('gameover'), 230);
  }, []);

  // Main loop: simulation, sound, effects, HUD sync and rendering.
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const fx = fxRef.current;
    const audio = audioRef.current;
    if (!fx) return;

    fx.reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { w, h };
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    };
    resize();

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(stage);
    window.addEventListener('resize', resize);

    let raf = 0;
    let last = performance.now();
    let hudAcc = 1;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      const eng = engineRef.current;
      const fxNow = fxRef.current;
      if (!eng || !fxNow) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const scr = screenRef.current;
      let events: GameEvent[] = [];
      if (scr === 'playing') events = eng.update(dt);
      else if (scr === 'menu') eng.update(dt);

      const { w, h } = sizeRef.current;
      const view = computeView(w, h);
      let ended = false;

      if (events.length > 0) {
        fxNow.handle(events, eng, view);
        for (const ev of events) {
          if (ev.type === 'lane') audio?.play('lane');
          else if (ev.type === 'jump') audio?.play('jump');
          else if (ev.type === 'roll') audio?.play('roll');
          else if (ev.type === 'land') {
            if (ev.hard) audio?.play('land');
          } else if (ev.type === 'coin') audio?.play('coin');
          else if (ev.type === 'power') audio?.play('power');
          else if (ev.type === 'shieldSave') audio?.play('shield');
          else if (ev.type === 'crash') audio?.play('crash');
          else if (ev.type === 'gameover') {
            ended = true;
            finishRun(ev);
          }
        }
      }

      fxNow.update(dt);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderGame(ctx, view, eng, fxNow, now / 1000);

      hudAcc += dt;
      if (hudAcc >= 0.07) {
        hudAcc = 0;
        if (!ended && (scr === 'playing' || scr === 'paused')) {
          const p = eng.player;
          const next: Hud = {
            score: Math.floor(eng.score),
            coins: eng.coins,
            distance: Math.floor(eng.distance),
            speed: eng.speed,
            shield: p.shield,
            magnet: p.magnet,
            double: p.double,
          };
          if (!sameHud(next, lastHudRef.current)) {
            lastHudRef.current = next;
            setHud(next);
          }
        }
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [finishRun]);

  const startRun = useCallback(() => {
    const audio = audioRef.current;
    audio?.unlock();
    audio?.play('start');

    engineRef.current = new RunnerEngine({ seed: makeSeed() });
    fxRef.current?.clear();
    lastHudRef.current = EMPTY_HUD;
    setHud(EMPTY_HUD);
    setResult(null);
    screenRef.current = 'playing';
    setScreen('playing');
    setHintOn(true);
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHintOn(false), 4600);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, []);

  const pauseGame = useCallback(() => {
    if (screenRef.current !== 'playing') return;
    screenRef.current = 'paused';
    setScreen('paused');
    setHintOn(false);
    audioRef.current?.play('click');
  }, []);

  const resumeGame = useCallback(() => {
    if (screenRef.current !== 'paused') return;
    screenRef.current = 'playing';
    setScreen('playing');
    audioRef.current?.play('click');
  }, []);

  const quitToMenu = useCallback(() => {
    if (hintTimer.current !== null) window.clearTimeout(hintTimer.current);
    engineRef.current = new RunnerEngine({ seed: 20241217, attract: true });
    fxRef.current?.clear();
    lastHudRef.current = EMPTY_HUD;
    setHud(EMPTY_HUD);
    setResult(null);
    setHintOn(false);
    screenRef.current = 'menu';
    setScreen('menu');
    audioRef.current?.play('click');
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    saveMuted(next);
    const audio = audioRef.current;
    audio?.unlock();
    audio?.setMuted(next);
    if (!next) audio?.play('click');
  };

  // Keyboard controls.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const scr = screenRef.current;
      const key = e.key;
      const target = e.target as HTMLElement | null;
      const onControl =
        !!target &&
        (target.tagName === 'BUTTON' ||
          target.tagName === 'A' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      const isGameKey =
        key === 'ArrowLeft' ||
        key === 'ArrowRight' ||
        key === 'ArrowUp' ||
        key === 'ArrowDown' ||
        key === ' ' ||
        key === 'a' ||
        key === 'A' ||
        key === 'd' ||
        key === 'D' ||
        key === 'w' ||
        key === 'W' ||
        key === 's' ||
        key === 'S';

      if (e.repeat) {
        if (scr === 'playing' && isGameKey) e.preventDefault();
        return;
      }

      if (scr === 'playing') {
        const eng = engineRef.current;
        if (!eng) return;
        switch (key) {
          case 'ArrowLeft':
          case 'a':
          case 'A':
            e.preventDefault();
            eng.moveLane(-1);
            break;
          case 'ArrowRight':
          case 'd':
          case 'D':
            e.preventDefault();
            eng.moveLane(1);
            break;
          case 'ArrowUp':
          case 'w':
          case 'W':
          case ' ':
            e.preventDefault();
            eng.jump();
            break;
          case 'ArrowDown':
          case 's':
          case 'S':
            e.preventDefault();
            eng.slide();
            break;
          case 'Escape':
          case 'p':
          case 'P':
            pauseGame();
            break;
          default:
            break;
        }
        return;
      }

      if (scr === 'paused') {
        if (key === 'Escape' || key === 'p' || key === 'P') {
          resumeGame();
          return;
        }
        if (onControl) return;
        if (key === 'Enter' || key === ' ') {
          e.preventDefault();
          resumeGame();
        }
        return;
      }

      // Menu and result screens: Enter or Space starts a fresh run.
      if (onControl) return;
      if (key === 'Enter' || key === ' ') {
        e.preventDefault();
        startRun();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pauseGame, resumeGame, startRun]);

  // Auto-pause when the tab loses focus.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && screenRef.current === 'playing') pauseGame();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pauseGame]);

  // Small development hook used by browser tests. It is stripped from production builds.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __skyline?: unknown }).__skyline = {
      getEngine: () => engineRef.current,
      getScreen: () => screenRef.current,
      startRun,
      pauseGame,
      resumeGame,
    };
    return () => {
      delete (window as unknown as { __skyline?: unknown }).__skyline;
    };
  }, [pauseGame, resumeGame, startRun]);

  // Swipe / drag controls on the play field.
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (screenRef.current !== 'playing') return;
    swipeRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || start.id !== e.pointerId || screenRef.current !== 'playing') return;
    const eng = engineRef.current;
    if (!eng) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;

    if (Math.abs(dx) > Math.abs(dy)) eng.moveLane(dx > 0 ? 1 : -1);
    else if (dy < 0) eng.jump();
    else eng.slide();
  };

  const press = (action: () => void) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (screenRef.current === 'playing') action();
  };

  const resultNote = result
    ? result.isBest
      ? 'That is a keeper. Think you can go further?'
      : result.best === result.score
        ? 'That run tied your best. One more go?'
        : `You are ${fmt(result.best - result.score)} points from your best.`
    : '';

  return (
    <main className={`app app--${screen}`}>
      <div
        className="stage"
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          swipeRef.current = null;
        }}
      >
        <canvas ref={canvasRef} className="stage__canvas" aria-label="Skyline Sprint rail yard" />

        {(screen === 'playing' || screen === 'paused') && (
          <header className="hud">
            <div className="hud__score">
              <span className="hud__label">Score</span>
              <span className="hud__value">{fmt(hud.score)}</span>
            </div>
            <div className="hud__right">
              <div className="hud__chip hud__chip--coin" aria-label={`${hud.coins} coins`}>
                <CoinIcon size={19} />
                <span>{fmt(hud.coins)}</span>
              </div>
              <div className="hud__chip hud__chip--dist" aria-label={`${hud.distance} metres`}>
                {fmt(hud.distance)} m
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={screen === 'paused' ? resumeGame : pauseGame}
                aria-label={screen === 'paused' ? 'Resume run' : 'Pause run'}
              >
                {screen === 'paused' ? <PlayIcon size={20} /> : <PauseIcon />}
              </button>
            </div>
          </header>
        )}

        {screen === 'playing' && (
          <>
            <div className="power-row" aria-live="polite">
              {hud.shield && (
                <div className="power power--shield">
                  <ShieldMiniIcon />
                  <span>Shield ready</span>
                </div>
              )}
              {hud.magnet > 0.05 && (
                <div
                  className="power power--magnet"
                  style={{ '--fill': Math.min(1, hud.magnet / POWER_SECONDS) } as CSSProperties}
                >
                  <span>Magnet</span>
                  <b>{Math.ceil(hud.magnet)}s</b>
                </div>
              )}
              {hud.double > 0.05 && (
                <div
                  className="power power--double"
                  style={{ '--fill': Math.min(1, hud.double / POWER_SECONDS) } as CSSProperties}
                >
                  <span>2× score</span>
                  <b>{Math.ceil(hud.double)}s</b>
                </div>
              )}
            </div>

            <div className={`run-hint ${hintOn ? 'is-on' : ''}`} aria-hidden={!hintOn}>
              <span className="hint-desktop">
                <kbd>←</kbd>
                <kbd>→</kbd> switch tracks <i>·</i> <kbd>↑</kbd> jump <i>·</i> <kbd>↓</kbd> roll
              </span>
              <span className="hint-touch">Swipe left, right, up or down</span>
            </div>

            <div className="dpad" aria-label="Touch controls">
              <button
                type="button"
                className="dpad__btn dpad__up"
                aria-label="Jump"
                onPointerDown={press(() => engineRef.current?.jump())}
              >
                <ArrowIcon dir="up" />
              </button>
              <button
                type="button"
                className="dpad__btn dpad__left"
                aria-label="Move left"
                onPointerDown={press(() => engineRef.current?.moveLane(-1))}
              >
                <ArrowIcon dir="left" />
              </button>
              <button
                type="button"
                className="dpad__btn dpad__down"
                aria-label="Roll"
                onPointerDown={press(() => engineRef.current?.slide())}
              >
                <ArrowIcon dir="down" />
              </button>
              <button
                type="button"
                className="dpad__btn dpad__right"
                aria-label="Move right"
                onPointerDown={press(() => engineRef.current?.moveLane(1))}
              >
                <ArrowIcon dir="right" />
              </button>
            </div>
          </>
        )}

        {screen === 'menu' && (
          <section className="menu" aria-label="Main menu">
            <div className="menu__top">
              <div className="brand">
                <span className="brand__badge">
                  <span className="brand__spark" aria-hidden="true" />
                  Endless rail runner
                </span>
                <h1 className="brand__title">
                  <span>Skyline</span>
                  <span>Sprint</span>
                </h1>
                <p className="brand__tag">
                  Outrun the last train home. Switch tracks, leap barriers, roll under gates, and
                  chase your best run.
                </p>
              </div>
              <div className="menu__actions">
                <button type="button" className="btn btn--play" onClick={startRun}>
                  <PlayIcon size={26} />
                  Start running
                </button>
                <p className="menu__best">
                  {best > 0 ? (
                    <>
                      Best run <strong>{fmt(best)}</strong>
                    </>
                  ) : (
                    <>No finished runs yet. Set the first mark.</>
                  )}
                </p>
              </div>
            </div>

            <div className="menu__bottom">
              <div className="keys-hint keys-hint--desktop" aria-label="Keyboard controls">
                <span>
                  <kbd>←</kbd>
                  <kbd>→</kbd> switch tracks
                </span>
                <span>
                  <kbd>↑</kbd> jump
                </span>
                <span>
                  <kbd>↓</kbd> roll
                </span>
                <span>
                  <kbd>P</kbd> pause
                </span>
              </div>
              <p className="keys-hint keys-hint--touch">
                Swipe left or right to switch tracks. Swipe up to jump. Swipe down to roll.
              </p>
              <p className="menu__tip">
                Land on train roofs for coin trails. Power-ups appear on the open track.
              </p>
            </div>
          </section>
        )}

        {screen === 'paused' && (
          <div className="overlay" role="dialog" aria-modal="true" aria-label="Paused">
            <div className="pause-card">
              <span className="ticket__kicker">Take five</span>
              <h2>Paused</h2>
              <p>
                Score {fmt(hud.score)} · {fmt(hud.coins)} coins · {fmt(hud.distance)} m
              </p>
              <div className="pause-card__actions">
                <button type="button" className="btn btn--play btn--md" onClick={resumeGame}>
                  Resume run
                </button>
                <div className="pause-card__row">
                  <button type="button" className="btn btn--ghost" onClick={startRun}>
                    Restart
                  </button>
                  <button type="button" className="btn btn--ghost" onClick={quitToMenu}>
                    Main menu
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    aria-pressed={muted}
                    onClick={toggleMute}
                  >
                    {muted ? 'Sound off' : 'Sound on'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {screen === 'over' && result && (
          <div
            className="overlay overlay--result"
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-title"
          >
            <div className="ticket">
              <span className="ticket__kicker">
                {result.isBest ? 'New personal best' : 'Run complete'}
              </span>
              <h2 id="result-title">{result.isBest ? 'You flew past your best!' : 'Run over'}</h2>
              <div className="ticket__score">
                <span>Score</span>
                <strong>{fmt(result.score)}</strong>
              </div>
              <div className="ticket__stats">
                <div>
                  <span>Best</span>
                  <strong>{fmt(result.best)}</strong>
                </div>
                <div>
                  <span>Coins</span>
                  <strong>{fmt(result.coins)}</strong>
                </div>
                <div>
                  <span>Distance</span>
                  <strong>{fmt(result.distance)} m</strong>
                </div>
              </div>
              <p className="ticket__note">{resultNote}</p>
              <div className="ticket__actions">
                <button type="button" className="btn btn--play btn--md" onClick={startRun} autoFocus>
                  Run again
                </button>
                <button type="button" className="btn btn--ghost" onClick={quitToMenu}>
                  Main menu
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {screen === 'menu' && (
        <button
          type="button"
          className="sound-btn"
          onClick={toggleMute}
          aria-label={muted ? 'Turn sound on' : 'Mute sound'}
          title={muted ? 'Turn sound on' : 'Mute sound'}
        >
          {muted ? <SoundOffIcon /> : <SoundOnIcon />}
        </button>
      )}
    </main>
  );
}
