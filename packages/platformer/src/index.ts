import type { ActionSample } from '@vibegg/input'

export interface JumpConfig {
  readonly coyoteMs: number
  readonly bufferMs: number
  readonly jumpVy: number
  readonly releaseCutVy: number
}

export interface JumpState {
  readonly coyoteLeftMs: number
  readonly bufferLeftMs: number
}

export interface JumpInput {
  readonly dtMs: number
  readonly grounded: boolean
  readonly jump: ActionSample
  readonly vy: number
}

export interface JumpStep {
  readonly state: JumpState
  readonly launched: boolean
  readonly fromBuffer: boolean
  readonly vy: number | null
}

export const DEFAULT_JUMP_CONFIG: JumpConfig = {
  coyoteMs: 100,
  bufferMs: 100,
  jumpVy: -520,
  releaseCutVy: -220,
}

export function initialJumpState(): JumpState {
  return { coyoteLeftMs: 0, bufferLeftMs: 0 }
}

export function stepJump(
  state: JumpState,
  input: Readonly<JumpInput>,
  cfg: JumpConfig,
): JumpStep {
  const dt = Math.max(0, input.dtMs)
  const coyoteLeftMs = input.grounded ? cfg.coyoteMs : Math.max(0, state.coyoteLeftMs - dt)

  if (input.jump.cancelled) {
    return {
      state: { coyoteLeftMs, bufferLeftMs: 0 },
      launched: false,
      fromBuffer: false,
      vy: null,
    }
  }

  const freshPress = input.jump.pressed
  const remainingBufferMs = Math.max(0, state.bufferLeftMs - dt)
  const canLaunch = input.grounded || coyoteLeftMs > 0

  if ((freshPress || remainingBufferMs > 0) && canLaunch) {
    const fromBuffer = !freshPress
    const shortLaunch = input.jump.released || (fromBuffer && !input.jump.held)
    const vy = shortLaunch ? Math.max(cfg.jumpVy, cfg.releaseCutVy) : cfg.jumpVy
    return {
      state: { coyoteLeftMs: 0, bufferLeftMs: 0 },
      launched: true,
      fromBuffer,
      vy,
    }
  }

  const bufferLeftMs = freshPress ? Math.max(0, cfg.bufferMs) : remainingBufferMs

  if (input.jump.released && input.vy < cfg.releaseCutVy) {
    return {
      state: { coyoteLeftMs, bufferLeftMs },
      launched: false,
      fromBuffer: false,
      vy: cfg.releaseCutVy,
    }
  }

  return {
    state: { coyoteLeftMs, bufferLeftMs },
    launched: false,
    fromBuffer: false,
    vy: null,
  }
}
