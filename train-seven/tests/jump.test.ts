import { describe, expect, it } from 'vitest'
import type { ActionSample } from '@vibegg/input'
import { DEFAULT_JUMP_CONFIG, initialJumpState, stepJump } from '@vibegg/platformer'

function jumpSample(overrides: Partial<ActionSample> = {}): ActionSample {
  return {
    pressed: false,
    pressedAtMs: null,
    held: false,
    released: false,
    cancelled: false,
    ...overrides,
  }
}

describe('stepJump', () => {
  it('accepts coyote press at 80 ms after leaving ledge and rejects at 130 ms', () => {
    const grounded = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: true, jump: jumpSample(), vy: 0 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(grounded.state.coyoteLeftMs).toBe(100)

    const at80 = stepJump(
      grounded.state,
      { dtMs: 80, grounded: false, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 80 }), vy: 40 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(at80.launched).toBe(true)
    expect(at80.fromBuffer).toBe(false)
    expect(at80.vy).toBe(-520)

    // Cannot double-jump after coyote launch
    const secondPress = stepJump(
      at80.state,
      { dtMs: 16, grounded: false, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 96 }), vy: -400 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(secondPress.launched).toBe(false)

    // Rejects press at 130 ms off ledge
    const at130 = stepJump(
      grounded.state,
      { dtMs: 130, grounded: false, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 130 }), vy: 120 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(at130.launched).toBe(false)
  })

  it('buffers a press before landing within 100 ms and clears buffer on cancellation while preserving coyote', () => {
    const airPress = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: false, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 10 }), vy: 100 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(airPress.launched).toBe(false)
    expect(airPress.state.bufferLeftMs).toBe(100)

    // Land 60 ms later -> launches from buffer
    const landed = stepJump(
      airPress.state,
      { dtMs: 60, grounded: true, jump: jumpSample({ held: true }), vy: 0 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(landed.launched).toBe(true)
    expect(landed.fromBuffer).toBe(true)
    expect(landed.vy).toBe(-520)

    // Cancellation clears bufferLeftMs while preserving remaining coyoteLeftMs
    const cancelled = stepJump(
      { coyoteLeftMs: 80, bufferLeftMs: 90 },
      { dtMs: 20, grounded: false, jump: jumpSample({ cancelled: true }), vy: 100 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(cancelled.launched).toBe(false)
    expect(cancelled.state.bufferLeftMs).toBe(0)
    expect(cancelled.state.coyoteLeftMs).toBe(60)
  })

  it('cuts upward velocity on release when faster than releaseCutVy', () => {
    const cut = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: false, jump: jumpSample({ released: true }), vy: -460 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(cut.vy).toBe(-220)

    const noCut = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: false, jump: jumpSample({ released: true }), vy: -120 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(noCut.vy).toBeNull()
  })

  it('launches buffered jump as short when released before landing and long when held', () => {
    // Press in air, then release in air before landing -> short jump (-220)
    const airPress = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: false, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 10 }), vy: 100 },
      DEFAULT_JUMP_CONFIG,
    )
    const airRelease = stepJump(
      airPress.state,
      { dtMs: 16, grounded: false, jump: jumpSample({ released: true, held: false }), vy: 140 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(airRelease.launched).toBe(false)
    expect(airRelease.state.bufferLeftMs).toBeGreaterThan(0)

    const landedShort = stepJump(
      airRelease.state,
      { dtMs: 16, grounded: true, jump: jumpSample({ held: false }), vy: 0 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(landedShort.launched).toBe(true)
    expect(landedShort.fromBuffer).toBe(true)
    expect(landedShort.vy).toBe(-220)

    // Press and release in the same airborne frame, then land -> short jump (-220)
    const singleFrameTapAir = stepJump(
      initialJumpState(),
      {
        dtMs: 16,
        grounded: false,
        jump: jumpSample({ pressed: true, held: false, released: true, pressedAtMs: 50 }),
        vy: 120,
      },
      DEFAULT_JUMP_CONFIG,
    )
    const landedFromTap = stepJump(
      singleFrameTapAir.state,
      { dtMs: 16, grounded: true, jump: jumpSample({ held: false }), vy: 0 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(landedFromTap.launched).toBe(true)
    expect(landedFromTap.fromBuffer).toBe(true)
    expect(landedFromTap.vy).toBe(-220)

    // Press and hold until landing -> full jump (-520)
    const landedHeld = stepJump(
      airPress.state,
      { dtMs: 16, grounded: true, jump: jumpSample({ held: true }), vy: 0 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(landedHeld.launched).toBe(true)
    expect(landedHeld.fromBuffer).toBe(true)
    expect(landedHeld.vy).toBe(-520)
  })

  it('allows direct ground and coyote jumps when bufferMs is zero without buffering airborne presses', () => {
    const zeroBufferCfg = { ...DEFAULT_JUMP_CONFIG, bufferMs: 0 }

    const directGround = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: true, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 10 }), vy: 0 },
      zeroBufferCfg,
    )
    expect(directGround.launched).toBe(true)
    expect(directGround.fromBuffer).toBe(false)
    expect(directGround.vy).toBe(-520)

    const airborneZero = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: false, jump: jumpSample({ pressed: true, held: true, pressedAtMs: 30 }), vy: 100 },
      zeroBufferCfg,
    )
    expect(airborneZero.launched).toBe(false)
    expect(airborneZero.state.bufferLeftMs).toBe(0)

    const landedAfterZero = stepJump(
      airborneZero.state,
      { dtMs: 16, grounded: true, jump: jumpSample({ held: true }), vy: 0 },
      zeroBufferCfg,
    )
    expect(landedAfterZero.launched).toBe(false)
  })
})
