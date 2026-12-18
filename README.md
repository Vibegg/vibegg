# Vibegg

Vibegg is a small TypeScript framework for making Phaser games with an agent. Start with a playable platformer, change one rule, then repeat a sequence of player inputs against the built game. [Train Seven Courier](./train-seven/README.md) shows the same packages in a complete one-handed game.

[Play both games](https://vibegg.github.io/vibegg/#games) · [Quickstart](#make-a-game) · [Scenario format](#replay-a-browser-scenario) · [MIT license](./LICENSE)

## Make a game

Use Git, Node.js 24 and npm. Start in a directory with room for two new folders, `vibegg` and `my-game`.

```sh
git clone https://github.com/Vibegg/vibegg.git
cd vibegg
node packages/cli/bin.mjs create ../my-game
cd ../my-game
npm install
npm run dev
```

Open the local address printed by Vite. In Lumen Hop, press Enter to start, hold Space or touch the screen to jump, and use R to restart. In a second terminal in the generated game, run the checks.

```sh
npx --no-install vibegg check
npm run scenario -- jump
npm run replay -- .vibegg/jump.json
npm run scenario -- course
```

Browser scenarios need Chromium or Chrome. If Chromium is missing, install it with `npx playwright install chromium` from the game directory. Rebuild after a source edit before replaying a trace. Use `npm run build` for a fresh build or `vibegg check` through the local npm binary for type checking, unit tests and the build.

## Where the framework lives

| Import | What it owns | What the game decides |
| --- | --- | --- |
| [@vibegg/core](./packages/core/src/index.ts) | Game lifetime and manual Arcade stepping | Scene, camera, level and collision responses |
| [@vibegg/input](./packages/input/src/index.ts) | Keyboard and pointer state, timestamps, cancellation | Action names, allowed actions, key and touch mappings |
| [@vibegg/platformer](./packages/platformer/src/index.ts) | Jump grace period, input buffering and variable jump height | Tuning, special moves and level geometry |
| [@vibegg/ui](./packages/ui/src/index.ts) | Button activation, press time and listener cleanup | HTML, CSS, labels, sound and phase transitions |
| [@vibegg/cli](./packages/cli/bin.mjs) | Project creation, development commands and scenario playback | Scenarios, visible expectations and game-specific tests |

The packages export TypeScript source for Vite. In this checkout, both the [starter](./templates/platformer/) and the [courier scene](./train-seven/src/scenes/play.ts) consume local packages. A generated game carries a snapshot under `vendor/` and can move to another machine. Editing this checkout later does not upgrade an existing snapshot. Keep the vendor directory with the source. No npm publication or global link is required.

## Try a change

Look for `stepJump` in [the scene](./templates/platformer/src/scene.ts). In the generated game's `src/config.ts`, add `bufferMs: 0` after the spread in `JUMP_CONFIG`. With a zero buffer, a fresh grounded press should still launch. An early press in the air should expire before landing. Test the rule in isolation, then try it with the keyboard and touch.

A scene samples input, applies the requested velocity, advances Arcade once and reads the resulting contacts. It owns the gameplay decisions. A small example of this boundary is [the courier's steam boost](./train-seven/src/game/steam.ts). The boost uses the original press time and excludes paused time. Only the courier knows what the steam means.

## Replay a browser scenario

A scenario is a short JSON sequence of player actions and UI expectations. See [jump](./templates/platformer/scenarios/jump.json), [the full course](./templates/platformer/scenarios/course.json) and [pause-release](./train-seven/scenarios/pause-release.json). Run against a local build. A passing scenario saves its inputs and observations under `.vibegg/`. Change the code, rebuild and replay that trace to check the same interaction. When an assertion fails, the runner reports the first mismatch and tries to save a screenshot. It leaves the last passing trace intact.

Use `press` for one keystroke, or `keyDown`, `waitMs` and `keyUp` for a held key. Use `visible` to check a selector and `text` with `includes` to check its content. A scenario allows up to 200 steps, 10 seconds per wait and 30 seconds of waits in total.

The runner exercises the game from startup using browser inputs. A trace describes the scripted run. It does not record arbitrary human play or restore a physics snapshot. Assertions only cover the observations in the scenario. Check animation, sound and touch comfort on a device.

## Work on the framework

Each game installs its own dependencies. The root CLI tests use the built courier game and its Playwright installation. Run these commands from the repository root.

```sh
cd train-seven
npm ci
node ../packages/cli/bin.mjs check
node ../packages/cli/bin.mjs scenario pause-release
node ../packages/cli/bin.mjs replay .vibegg/pause-release.json
npm run test:e2e
node scripts/standalone.mjs
node scripts/check-offline.mjs
cd ..
npm test
```

See [the contributor guide](./AGENTS.md) for change boundaries. Run `node packages/cli/bin.mjs help` for the CLI reference.

## Build the site and offline games

Run `npm run site` from the repository root with Node.js 24 and npm. This installs the locked dependencies in both games, tests them and builds the [landing page](./site/) in `dist/`. Open `dist/index.html` in Chrome. Each game is also a self-contained HTML file you can save and play offline. The [Pages workflow](./.github/workflows/pages.yml) publishes only this output from `main`.

## Local benchmark

The [optional Python collector](./benchmark/README.md) takes events from a host and evaluator and exports JSON and Excel. The example uses synthetic data. There is no automatic integration with T3 or a model provider, and no measured speed or token savings yet.

## License

Vibegg and its examples use the [MIT license](./LICENSE). Keep the notice in `vendor/LICENSE` with generated projects. The offline games include the Phaser and EventEmitter3 notices. The site uses [Space Grotesk](./site/fonts/space-grotesk-LICENSE.txt) and [Jersey 10](./site/fonts/jersey-10-LICENSE.txt) under the SIL Open Font License.
