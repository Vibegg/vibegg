# Train Seven Courier

A 25-second rooftop auto-runner built with Vite, strict TypeScript, Phaser 3 Arcade Physics, and the local `@vibegg/core`, `@vibegg/input`, `@vibegg/platformer`, and `@vibegg/ui` packages. Grab a parcel and clear the steam-boosted rooftop gap to reach Train Seven before departure.

## Play offline

Build the standalone file with the commands below, then open `Train-Seven-Courier.html` in Chrome. The file contains the game, artwork, and sound. You can move it to another folder and play without a server.

The courier runs automatically. Jump for the floating parcel. If you miss it, a second one appears on the next roof. For the widest gap, wait for the steam plume and hold your jump as it appears.

## Develop

This project links four sibling local packages (`../packages/core`, `../packages/input`, `../packages/platformer`, and `../packages/ui`) via `file:` dependencies without npm workspaces. Keep the sibling `packages/` directory in place when installing or building.

```sh
cd train-seven
npm ci
npm run dev
```

Run `npm run build` to compile the release. Preview it locally with `npm run preview`. To refresh the offline copy after a source change, run the following from the project directory.

```sh
npm run build
node scripts/standalone.mjs
```

## Controls

- **Start** with `Enter` or tap **Start run**.
- **Jump** with `Space`, `ArrowUp`, `W` or a tap on the lower half of the screen. Hold for more height.
- **Pause or resume** with `Escape`, `P` or the on-screen buttons. Losing focus pauses the game.
- **Retry** with `R` or the **Retry** button. Wait 400 ms after the result, then press again.

## Verification

1. Run `npm test` for `@vibegg/input`, `@vibegg/platformer`, `@vibegg/core`, `@vibegg/ui`, parcel collection, the deadline, retry, and steam boost rules.
2. Run `npm run build` for strict type checking and the Vite build. Install Chromium with `npx playwright install chromium` if needed.
3. Stop any existing preview on port 4173. Run `npm run test:e2e` to start a temporary preview, test loss and retry with simulated touch, and win with the keyboard.
4. After packaging, run `node scripts/check-offline.mjs` to open the single file in a 390 × 844 phone viewport, pause and win using simulated touch. The check fails on browser errors or network requests. Screenshots go to `artifacts/`.

## Limitations

- Single curated 4-roof sunset route (`train-seven-sunset`) with fixed `260 px/s` auto-run speed.
- Sound starts after the first gesture. Thumb comfort and speaker balance still need a physical phone check.
- Browser tests use Chromium. On macOS, the test runner can fall back to a cached Playwright browser.
