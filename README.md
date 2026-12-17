# Skyline Sprint

An original, free endless rail runner that runs in the browser. Switch between three tracks, jump low barriers, roll under overhead gates, dodge trains, run along train roofs, grab coins and power-ups, and chase your best score as the sky turns from sunset to night.

## Play

```bash
npm install
npm run dev
```

Open the URL shown in the terminal. For a production build:

```bash
npm run build
npm run preview
```

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Switch track | `←` / `→` or `A` / `D` | Swipe left / right, or use the arrow pad |
| Jump | `↑`, `W` or `Space` | Swipe up, or tap the up arrow |
| Roll | `↓` or `S` | Swipe down, or tap the down arrow |
| Pause / resume | `P` or `Esc` | Pause button |
| Start / restart | `Enter` or `Space` | On-screen button |

## Game rules

- Three tracks: low barriers must be jumped, overhead gates must be rolled under, and trains must be dodged or jumped onto from the front.
- Falling off a train is safe. Running into the side or front of a train is not.
- Coins sit on the track and on train roofs. Collect them for bonus points.
- Power-ups: a bubble shield absorbs one crash, the coin magnet pulls in nearby coins for 9 seconds, and the 2× token doubles all points for 9 seconds.
- The run speeds up over time. The scene shifts from sunset to night as you go.
- Your best score is saved in the browser.

## Tech

- React 19 + TypeScript + Vite
- Canvas 2D renderer with a custom pseudo-3D perspective
- Pure simulation engine in `src/game/engine.ts`, covered by Vitest tests
- Synthesized sound effects with the Web Audio API (no audio files)
- Local fonts from Fontsource (Lilita One and Nunito)

## Project layout

```text
src/
  App.tsx              screens, HUD, input, game loop
  styles.css           layout and visual design
  game/
    engine.ts          game rules and level generation
    renderer.ts        canvas drawing
    view.ts            projection and colour helpers
    fx.ts              particles, rings, floating text
    audio.ts           Web Audio sound effects
    engine.test.ts     simulation tests
```

## Tests

```bash
npm test
```
