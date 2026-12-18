# AGENTS.md

Guide for coding agents editing this platformer template.

## Architecture

- Keep gameplay data editable in `src/config.ts` and `src/level.ts`.
- Keep pure game rules in `src/rules.ts` (no Phaser or DOM imports) and test them in `tests/`.
- Keep procedural visuals in `src/art.ts`.
- Keep DOM state and button bindings in `src/hud.ts`.
- Keep scene orchestration thin in `src/scene.ts`. Sample inputs and advance physics once per active frame.

## Shared `@vibegg/*` Contracts

- `@vibegg/core` provides `createGame(config)` to mount/dispose Phaser and `configureArcade(this.physics)` for manual physics stepping (`stepPhysics(dtMs)`).
- `@vibegg/input` provides `bindInput`. Pass `getAllowed` and call `input.sample(allowed)` once per frame. Route HUD buttons through `input.trigger(action, atMs)`.
- `@vibegg/platformer` provides `stepJump`, `initialJumpState`, and `DEFAULT_JUMP_CONFIG` for coyote time, jump buffering, and variable-height jumps.
- `@vibegg/ui` provides `bindButton(button, onPress)`. Call its disposer on scene cleanup.

## Verification

- `npm run typecheck`
- `npm run test`
- `npm run build`
- `npm run scenario -- jump` (keep `scenarios/jump.json` aligned with `#start-btn` and `#status` text `"Airborne"`)
- `npm run replay -- .vibegg/jump.json`
- `npm run scenario -- course` checks a full win and restart. After a level change, confirm that the route still works before updating its input timings.
