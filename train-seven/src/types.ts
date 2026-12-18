export type GamePhase = 'menu' | 'playing' | 'paused' | 'won' | 'lost'
export type PackageStatus = 'waiting' | 'backup' | 'carried' | 'missed'
export type LossReason = 'fall' | 'timeout' | 'missed'
export type HudAction = 'start' | 'pause' | 'resume' | 'retry'
export type GameAction = 'jump' | HudAction
export type SoundName = 'step' | 'jump' | 'pickup' | 'steam' | 'bell'

export interface ArtRoof {
  readonly x: number
  readonly y: number
  readonly width: number
}

export interface ArtPickup {
  readonly x: number
  readonly y: number
}

export interface ArtFrame {
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly originX: number
  readonly groundY: number
  readonly timeMs: number
  readonly playerX: number
  readonly playerY: number
  readonly vy: number
  readonly grounded: boolean
  readonly carrying: boolean
  readonly boosted: boolean
  readonly roofs: readonly ArtRoof[]
  readonly pickups: readonly ArtPickup[]
  readonly stationX: number
  readonly steamX: number
  readonly steamVisible: boolean
  readonly phase: GamePhase
}

export interface HudView {
  readonly phase: GamePhase
  readonly remainingMs: number
  readonly packageStatus: PackageStatus
  readonly steamReady: boolean
  readonly retryReady: boolean
  readonly reason: LossReason | null
  readonly progress: number
}
