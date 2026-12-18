import { describe, expect, it } from 'vitest'
import {
  applySteamBoost,
  DEFAULT_STEAM_CONFIG,
  initialSteamState,
  isSteamWindowOpen,
  pauseSteamCue,
  resumeSteamCue,
  stepSteamCue,
} from '../src/game/steam'
import type { ActionSample } from '@vibegg/input'
import { DEFAULT_JUMP_CONFIG, initialJumpState, stepJump } from '@vibegg/platformer'
import { RAW_TRAIN_SEVEN_LEVEL, validateCourierLevel } from '../src/levels/courierLevel'

function makeSample(overrides: Partial<ActionSample> = {}): ActionSample {
  return {
    pressed: false,
    pressedAtMs: null,
    held: false,
    released: false,
    cancelled: false,
    ...overrides,
  }
}

describe('steam boost and route reachability', () => {
  it('evaluates pressedAtMs against cueShownAtMs on a shared clock regardless of frame delay', () => {
    const cueShownAtMs = 1000
    const noCueSteam = stepSteamCue(initialSteamState(), 990, false)
    const cueSteam = stepSteamCue(noCueSteam, cueShownAtMs, true)

    const checkPress = (
      steamState: typeof cueSteam,
      pressedAtMs: number | null,
      frameDtMs: number,
      sampleOverrides: Partial<ActionSample> = {},
    ) => {
      const sample = makeSample({
        pressed: true,
        held: true,
        pressedAtMs,
        ...sampleOverrides,
      })
      const jump = stepJump(
        initialJumpState(),
        { dtMs: frameDtMs, grounded: true, jump: sample, vy: 0 },
        DEFAULT_JUMP_CONFIG,
      )
      return applySteamBoost(steamState, jump, sample, true, 260, DEFAULT_STEAM_CONFIG)
    }

    // Before cue is shown -> rejected
    expect(checkPress(noCueSteam, 995, 16).boosted).toBe(false)
    expect(checkPress(cueSteam, 999, 16).boosted).toBe(false)

    // 210 ms and 239 ms after cue -> accepted even when processed in a very late frame (300 ms)
    const at210Late = checkPress(cueSteam, cueShownAtMs + 210, 300)
    expect(at210Late.boosted).toBe(true)
    expect(at210Late.vx).toBe(390)
    expect(at210Late.vy).toBe(-640)

    const at239Late = checkPress(cueSteam, cueShownAtMs + 239, 300)
    expect(at239Late.boosted).toBe(true)
    expect(at239Late.vx).toBe(390)
    expect(at239Late.vy).toBe(-640)

    // 240 ms and 280 ms after cue -> rejected even on fast frames
    const at240 = checkPress(cueSteam, cueShownAtMs + 240, 16)
    expect(at240.boosted).toBe(false)
    expect(at240.vx).toBe(260)
    expect(at240.vy).toBe(-520)

    const at280 = checkPress(cueSteam, cueShownAtMs + 280, 16)
    expect(at280.boosted).toBe(false)
    expect(at280.vx).toBe(260)
    expect(at280.vy).toBe(-520)

    // Stale, cancelled, or missing timestamp inputs -> rejected
    expect(checkPress(cueSteam, cueShownAtMs + 210, 16, { cancelled: true }).boosted).toBe(false)
    expect(checkPress(cueSteam, null, 16).boosted).toBe(false)
    expect(checkPress(cueSteam, cueShownAtMs + 210, 16, { pressed: false }).boosted).toBe(false)
  })

  it('excludes paused duration from the steam boost window', () => {
    const cueShownAtMs = 1000
    let steam = stepSteamCue(initialSteamState(), cueShownAtMs, true)

    // Pause 100 ms into window, remain paused for 5000 ms, then resume at 6100 ms
    steam = pauseSteamCue(steam, 1100)
    expect(isSteamWindowOpen(steam, DEFAULT_STEAM_CONFIG, 5000)).toBe(true)
    steam = resumeSteamCue(steam, 6100)
    expect(steam.pausedTotalMs).toBe(5000)

    const checkAt = (activeDelayMs: number) => {
      const sample = makeSample({
        pressed: true,
        held: true,
        pressedAtMs: cueShownAtMs + 5000 + activeDelayMs,
      })
      const jump = stepJump(
        initialJumpState(),
        { dtMs: 16, grounded: true, jump: sample, vy: 0 },
        DEFAULT_JUMP_CONFIG,
      )
      return applySteamBoost(steam, jump, sample, true, 260, DEFAULT_STEAM_CONFIG)
    }

    expect(checkAt(210).boosted).toBe(true)
    expect(checkAt(239).boosted).toBe(true)
    expect(checkAt(240).boosted).toBe(false)
    expect(checkAt(280).boosted).toBe(false)
  })

  it('places both pickups ahead of runner at spawn and clears Gap 3 only with boost', () => {
    const validated = validateCourierLevel(RAW_TRAIN_SEVEN_LEVEL, 25_000)
    expect(validated.ok).toBe(true)
    if (!validated.ok) return
    const level = validated.value

    const runnerAt6s = level.playerStartX + 260 * 6
    const runnerAt12s = level.playerStartX + 260 * 12
    const primary = level.pickups.find((p) => p.id === level.primaryId)!
    const backup = level.pickups.find((p) => p.id === level.backupId)!

    expect(primary.x - runnerAt6s).toBeGreaterThanOrEqual(300)
    expect(backup.x - runnerAt12s).toBeGreaterThanOrEqual(300)

    // Simulate 10 ms steps across Gap 3 (Roof 3 ends at 4680, Roof 4 starts at 4920 at y = -16)
    const roof3 = level.roofs[2]!
    const roof4 = level.roofs[3]!
    const simulateSteamGap = (delayAfterCueMs: number) => {
      const dt = 10
      const g = 1400
      let x = level.steamTriggerX - 20
      let y = roof3.y
      let vy = 0
      let vx = 260
      let grounded = true
      let steam = initialSteamState()
      let jump = initialJumpState()
      let jumped = false

      for (let step = 0; step < 300; step++) {
        const nowMs = step * dt
        const triggerJump =
          !jumped && steam.cueShownAtMs !== null && nowMs - steam.cueShownAtMs >= delayAfterCueMs
        if (triggerJump) jumped = true
        const sample = makeSample({
          pressed: triggerJump,
          held: jumped,
          pressedAtMs: triggerJump ? nowMs : null,
        })
        const jOut = stepJump(jump, { dtMs: dt, grounded, jump: sample, vy }, DEFAULT_JUMP_CONFIG)
        jump = jOut.state
        const sOut = applySteamBoost(steam, jOut, sample, grounded, 260, DEFAULT_STEAM_CONFIG)
        steam = sOut.state
        vx = sOut.vx
        if (sOut.vy !== null) vy = sOut.vy

        // Integrate motion
        if (!grounded) vy += (g * dt) / 1000
        x += (vx * dt) / 1000
        y += (vy * dt) / 1000

        const onRoof3 = x - 12 <= roof3.x + roof3.width && x + 12 >= roof3.x && y >= roof3.y && vy >= 0
        const onRoof4 = x + 12 >= roof4.x && x - 12 <= roof4.x + roof4.width && y >= roof4.y && vy >= 0 && y <= roof4.y + 30
        if (onRoof3) {
          y = roof3.y
          vy = 0
          grounded = true
        } else if (onRoof4) {
          return { landedRoof4: true, x }
        } else {
          grounded = false
        }
        if (y > level.fallY) return { landedRoof4: false, x }

        steam = stepSteamCue(steam, nowMs, x >= level.steamTriggerX)
      }
      return { landedRoof4: false, x }
    }

    expect(simulateSteamGap(210).landedRoof4).toBe(true)
    expect(simulateSteamGap(240).landedRoof4).toBe(false)
    expect(simulateSteamGap(280).landedRoof4).toBe(false)
  })

  it('clears prior flightBoostVx on a buffered normal jump launched on landing', () => {
    const steamWithPriorBoost = {
      cueShownAtMs: 1000,
      pausedAtMs: null,
      pausedTotalMs: 0,
      flightBoostVx: DEFAULT_STEAM_CONFIG.boostVx,
    }

    // Press jump while airborne to buffer it
    const airSample = makeSample({ pressed: true, held: true, pressedAtMs: 1050 })
    const airJump = stepJump(
      initialJumpState(),
      { dtMs: 16, grounded: false, jump: airSample, vy: 120 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(airJump.launched).toBe(false)

    const airSteam = applySteamBoost(steamWithPriorBoost, airJump, airSample, false, 260, DEFAULT_STEAM_CONFIG)
    expect(airSteam.state.flightBoostVx).toBe(DEFAULT_STEAM_CONFIG.boostVx)

    // Land on the next frame: buffered normal jump launches on a grounded step
    const landSample = makeSample({ pressed: false, held: true })
    const landJump = stepJump(
      airJump.state,
      { dtMs: 16, grounded: true, jump: landSample, vy: 0 },
      DEFAULT_JUMP_CONFIG,
    )
    expect(landJump.launched).toBe(true)
    expect(landJump.fromBuffer).toBe(true)

    const landSteam = applySteamBoost(airSteam.state, landJump, landSample, true, 260, DEFAULT_STEAM_CONFIG)
    expect(landSteam.boosted).toBe(false)
    expect(landSteam.state.flightBoostVx).toBeNull()
    expect(landSteam.vx).toBe(260)
    expect(landSteam.vy).toBe(DEFAULT_JUMP_CONFIG.jumpVy)
  })
})
