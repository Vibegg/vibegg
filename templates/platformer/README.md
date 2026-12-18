# Lumen Hop

Lightweight Phaser 3 Arcade platformer template built on `@vibegg/core`, `@vibegg/input`, `@vibegg/platformer`, and `@vibegg/ui`. Uses procedural canvas art with zero external assets and works on desktop and mobile.

Run `npm install` and `npm run dev` with Node.js 24. For browser tests, build first with `npx --no-install vibegg check`. Install Chromium with `npx playwright install chromium` if Chrome is unavailable.

## Controls

- **Jump** with `Space`, `ArrowUp`, `W`, or tap/hold anywhere on the canvas (hold for a higher jump)
- **Start or play again** with `Enter` or the on-screen button
- **Restart a run** with `R` or the top-right **Restart** button

## Scripts

- `npm run dev` — start Vite dev server
- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm run test` — run Vitest unit tests
- `npm run build` — typecheck and build static bundle (`base: './'`)
- `npm run scenario -- jump` — run Playwright scenario `scenarios/jump.json` via `@vibegg/cli`
- `npm run scenario -- course` — play to the beacon and start another run
- `npm run replay -- .vibegg/jump.json` — replay a recorded trace via `@vibegg/cli`

## Project Layout

- `src/config.ts` — game dimensions, physics, jump feel, scoring, and color palette
- `src/level.ts` — declarative platforms, shards, hazards, spring pads, and goal beacon
- `src/rules.ts` — pure scoring, streak multiplier, and progress rules (tested by Vitest)
- `src/art.ts` — procedural textures and parallax dusk backdrop
- `src/hud.ts` — DOM HUD & overlay controller wired with `@vibegg/ui`
- `src/scene.ts` — `LumenHopScene` connecting Phaser Arcade, `@vibegg/core`, `@vibegg/input`, and `@vibegg/platformer`
- `src/main.ts` — game bootstrap via `createGame`
- `tests/rules.test.ts` — unit tests for shard streak & finish rules
- `scenarios/jump.json` — end-to-end jump scenario for `@vibegg/cli`

## Customizing

- Tune jump feel, run speed, or colors in `src/config.ts`.
- Edit or add terraces, shards, springs, and ember spikes in `src/level.ts`.
- Add or change scoring rules in `src/rules.ts` and cover them in `tests/rules.test.ts`.
