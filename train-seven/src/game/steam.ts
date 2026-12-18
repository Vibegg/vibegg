import type { ActionSample } from '@vibegg/input'
import type { JumpStep } from '@vibegg/platformer'

export interface SteamConfig {
  readonly windowMs: number
  readonly boostVx: number
  readonly boostVy: number
}

export interface SteamState {
  readonly cueShownAtMs: number | null
  readonly pausedAtMs: number | null
  readonly pausedTotalMs: number
  readonly flightBoostVx: number | null
}

export interface SteamStep {
  readonly state: SteamState
  readonly boosted: boolean
  readonly vx: number
  readonly vy: number | null
}

export const DEFAULT_STEAM_CONFIG: SteamConfig = {
  windowMs: 240,
  boostVx: 390,
  boostVy: -640,
}

export function initialSteamState(): SteamState {
  return {
    cueShownAtMs: null,
    pausedAtMs: null,
    pausedTotalMs: 0,
    flightBoostVx: null,
  }
}

export function isSteamWindowOpen(
  state: SteamState,
  cfg: SteamConfig,
  atMs: number,
): boolean {
  if (state.cueShownAtMs === null || !Number.isFinite(atMs)) return false
  const effectiveAtMs = state.pausedAtMs !== null ? state.pausedAtMs : atMs
  const elapsedMs = effectiveAtMs - state.cueShownAtMs - state.pausedTotalMs
  return elapsedMs >= 0 && elapsedMs < cfg.windowMs
}

export function stepSteamCue(
  state: SteamState,
  nowMs: number,
  cueTriggered: boolean,
): SteamState {
  if (state.cueShownAtMs === null && cueTriggered) {
    return { ...state, cueShownAtMs: nowMs }
  }
  return state
}

export function pauseSteamCue(state: SteamState, nowMs: number): SteamState {
  if (state.cueShownAtMs === null || state.pausedAtMs !== null) return state
  const minPauseMs = state.cueShownAtMs + state.pausedTotalMs
  return {
    ...state,
    pausedAtMs: Number.isFinite(nowMs) ? Math.max(minPauseMs, nowMs) : minPauseMs,
  }
}

export function resumeSteamCue(state: SteamState, nowMs: number): SteamState {
  if (state.cueShownAtMs === null || state.pausedAtMs === null) return state
  const pausedDeltaMs = Number.isFinite(nowMs) ? Math.max(0, nowMs - state.pausedAtMs) : 0
  return {
    ...state,
    pausedAtMs: null,
    pausedTotalMs: state.pausedTotalMs + pausedDeltaMs,
  }
}

export function applySteamBoost(
  state: SteamState,
  jump: JumpStep,
  jumpSample: Pick<ActionSample, 'pressed' | 'pressedAtMs' | 'cancelled'>,
  grounded: boolean,
  baseVx: number,
  cfg: SteamConfig,
): SteamStep {
  const pressedAtMs = jumpSample.pressedAtMs
  const freshValidPress =
    jumpSample.pressed &&
    !jumpSample.cancelled &&
    pressedAtMs !== null &&
    Number.isFinite(pressedAtMs)

  const canBoost =
    jump.launched &&
    !jump.fromBuffer &&
    freshValidPress &&
    state.pausedAtMs === null &&
    isSteamWindowOpen(state, cfg, pressedAtMs)

  if (canBoost) {
    return {
      state: { ...state, flightBoostVx: cfg.boostVx },
      boosted: true,
      vx: cfg.boostVx,
      vy: cfg.boostVy,
    }
  }

  // Clear horizontal flight boost on any grounded step (unless launching into a boost above).
  const flightBoostVx = grounded ? null : state.flightBoostVx
  const nextState =
    flightBoostVx === state.flightBoostVx ? state : { ...state, flightBoostVx }

  return {
    state: nextState,
    boosted: flightBoostVx !== null,
    vx: flightBoostVx ?? baseVx,
    vy: jump.vy,
  }
}
