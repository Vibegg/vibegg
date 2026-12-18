import type { CourierLevel } from '../levels/courierLevel'
import type { GameAction, GamePhase, HudView, LossReason, PackageStatus } from '../types'
import { isSteamWindowOpen, type SteamConfig, type SteamState } from './steam'

export interface CourierConfig {
  readonly deadlineMs: number
  readonly retryLockMs: number
  readonly autoRunVx: number
}

export const DEFAULT_COURIER_CONFIG: CourierConfig = {
  deadlineMs: 25_000,
  retryLockMs: 400,
  autoRunVx: 260,
}

export interface CourierState {
  readonly phase: GamePhase
  readonly elapsedMs: number
  readonly endElapsedMs: number
  readonly packageStatus: PackageStatus
  readonly collected: ReadonlySet<string>
  readonly reason: LossReason | null
}

export interface PhysicsContacts {
  readonly grounded: boolean
  readonly fell: boolean
  readonly reachedStation: boolean
  readonly touchedPickup: string | null
  readonly passedBackup: boolean
}

export interface CourierSignals {
  readonly dtGameMs: number
  readonly dtEndMs: number
  readonly contacts: PhysicsContacts | null
  readonly startPressed: boolean
  readonly pausePressed: boolean
  readonly resumePressed: boolean
  readonly retryPressedAtEndMs: number | null
}

const PHASE_ACTIONS: Readonly<Record<GamePhase, ReadonlySet<GameAction>>> = {
  menu: new Set<GameAction>(['start']),
  playing: new Set<GameAction>(['jump', 'pause']),
  paused: new Set<GameAction>(['resume']),
  won: new Set<GameAction>(['retry']),
  lost: new Set<GameAction>(['retry']),
}

export function allowedActionsFor(phase: GamePhase): ReadonlySet<GameAction> {
  return PHASE_ACTIONS[phase]
}

export function initialCourierState(phase: 'menu' | 'playing'): CourierState {
  return {
    phase,
    elapsedMs: 0,
    endElapsedMs: 0,
    packageStatus: 'waiting',
    collected: new Set<string>(),
    reason: null,
  }
}

export function stepCourier(
  state: CourierState,
  sig: CourierSignals,
  level: CourierLevel,
  cfg: CourierConfig,
): CourierState {
  if (state.phase === 'menu') {
    if (sig.startPressed) {
      return initialCourierState('playing')
    }
    return state
  }

  if (state.phase === 'paused') {
    if (sig.resumePressed) {
      return { ...state, phase: 'playing' }
    }
    return state
  }

  if (state.phase === 'won' || state.phase === 'lost') {
    const endElapsedMs = state.endElapsedMs + Math.max(0, sig.dtEndMs)
    if (
      sig.retryPressedAtEndMs !== null &&
      sig.retryPressedAtEndMs >= cfg.retryLockMs
    ) {
      return initialCourierState('playing')
    }
    return { ...state, endElapsedMs }
  }

  // Playing phase
  if (sig.pausePressed) {
    return { ...state, phase: 'paused' }
  }

  const elapsedMs = state.elapsedMs + Math.max(0, sig.dtGameMs)
  const contacts = sig.contacts

  // Exclusive 25,000 ms deadline: timeout wins ties before fall or station delivery.
  if (elapsedMs >= cfg.deadlineMs) {
    return {
      ...state,
      elapsedMs: cfg.deadlineMs,
      endElapsedMs: 0,
      phase: 'lost',
      reason: 'timeout',
    }
  }

  let packageStatus = state.packageStatus
  let collected = state.collected

  const primary = level.pickups.find((p) => p.id === level.primaryId)!
  const backup = level.pickups.find((p) => p.id === level.backupId)!

  // Resolve valid pickup before checking backup miss or station arrival.
  if (contacts?.touchedPickup) {
    const id = contacts.touchedPickup
    if (
      id === level.primaryId &&
      elapsedMs >= primary.spawnAtMs &&
      !collected.has(level.primaryId)
    ) {
      const nextCollected = new Set(collected)
      nextCollected.add(level.primaryId)
      collected = nextCollected
      packageStatus = 'carried'
    } else if (
      id === level.backupId &&
      elapsedMs >= backup.spawnAtMs &&
      !collected.has(level.primaryId) &&
      !collected.has(level.backupId)
    ) {
      const nextCollected = new Set(collected)
      nextCollected.add(level.backupId)
      collected = nextCollected
      packageStatus = 'carried'
    }
  }

  if (packageStatus !== 'carried') {
    if (packageStatus === 'waiting' && elapsedMs >= backup.spawnAtMs) {
      packageStatus = 'backup'
    }
    if (contacts?.passedBackup && elapsedMs >= backup.spawnAtMs) {
      return {
        ...state,
        elapsedMs,
        endElapsedMs: 0,
        packageStatus: 'missed',
        collected,
        phase: 'lost',
        reason: 'missed',
      }
    }
  }

  if (contacts?.fell) {
    return {
      ...state,
      elapsedMs,
      endElapsedMs: 0,
      packageStatus,
      collected,
      phase: 'lost',
      reason: 'fall',
    }
  }

  if (contacts?.reachedStation && packageStatus === 'carried') {
    return {
      ...state,
      elapsedMs,
      endElapsedMs: 0,
      packageStatus,
      collected,
      phase: 'won',
      reason: null,
    }
  }

  return {
    ...state,
    elapsedMs,
    packageStatus,
    collected,
  }
}

export function activePickupsForState(
  state: CourierState,
  level: CourierLevel,
): readonly { readonly id: string; readonly x: number; readonly y: number }[] {
  if (state.packageStatus === 'carried' || state.packageStatus === 'missed') {
    return []
  }
  const primary = level.pickups.find((p) => p.id === level.primaryId)!
  const backup = level.pickups.find((p) => p.id === level.backupId)!

  if (state.phase === 'menu') return []

  const visible: { id: string; x: number; y: number }[] = []
  if (
    state.elapsedMs >= primary.spawnAtMs &&
    state.elapsedMs < backup.spawnAtMs &&
    !state.collected.has(primary.id)
  ) {
    visible.push({ id: primary.id, x: primary.x, y: primary.y })
  }
  if (
    state.elapsedMs >= backup.spawnAtMs &&
    !state.collected.has(primary.id) &&
    !state.collected.has(backup.id)
  ) {
    visible.push({ id: backup.id, x: backup.x, y: backup.y })
  }
  return visible
}

export function toCourierHud(
  state: CourierState,
  steam: SteamState,
  courierCfg: CourierConfig,
  steamCfg: SteamConfig,
  playerX: number,
  level: CourierLevel,
  nowMs = 0,
): HudView {
  const remainingMs = Math.max(0, courierCfg.deadlineMs - state.elapsedMs)
  const retryReady =
    (state.phase === 'won' || state.phase === 'lost') &&
    state.endElapsedMs >= courierCfg.retryLockMs
  const span = Math.max(1, level.stationX - level.playerStartX)
  const progress = Math.min(1, Math.max(0, (playerX - level.playerStartX) / span))

  return {
    phase: state.phase,
    remainingMs,
    packageStatus: state.packageStatus,
    steamReady: state.phase === 'playing' && isSteamWindowOpen(steam, steamCfg, nowMs),
    retryReady,
    reason: state.reason,
    progress,
  }
}
