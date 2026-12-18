import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COURIER_CONFIG,
  initialCourierState,
  stepCourier,
  toCourierHud,
} from '../src/game/courier'
import { DEFAULT_STEAM_CONFIG, initialSteamState } from '../src/game/steam'
import { RAW_TRAIN_SEVEN_LEVEL, validateCourierLevel } from '../src/levels/courierLevel'

const validated = validateCourierLevel(RAW_TRAIN_SEVEN_LEVEL, DEFAULT_COURIER_CONFIG.deadlineMs)
if (!validated.ok) throw new Error(validated.error.reason)
const level = validated.value

describe('validateCourierLevel', () => {
  it('validates the default route and rejects invalid/duplicate data', () => {
    expect(validated.ok).toBe(true)

    const dupPickup = validateCourierLevel(
      {
        ...RAW_TRAIN_SEVEN_LEVEL,
        pickups: [
          { id: 'pkg-1', spawnAtMs: 6000, x: 2020, y: -88 },
          { id: 'pkg-1', spawnAtMs: 12000, x: 3580, y: -76 },
        ],
      },
      25_000,
    )
    expect(dupPickup.ok).toBe(false)

    const badOrder = validateCourierLevel(
      {
        ...RAW_TRAIN_SEVEN_LEVEL,
        pickups: [
          { id: 'pkg-primary', spawnAtMs: 14000, x: 2020, y: -88 },
          { id: 'pkg-backup', spawnAtMs: 12000, x: 3580, y: -76 },
        ],
      },
      25_000,
    )
    expect(badOrder.ok).toBe(false)
  })
})

describe('stepCourier', () => {
  it('enforces exclusive 25,000 ms deadline and tie-breaking', () => {
    let state = initialCourierState('playing')
    // Collect primary at 6,000 ms
    state = stepCourier(
      state,
      {
        dtGameMs: 6000,
        dtEndMs: 0,
        contacts: {
          grounded: false,
          fell: false,
          reachedStation: false,
          touchedPickup: level.primaryId,
          passedBackup: false,
        },
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: null,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(state.packageStatus).toBe('carried')

    // Deliver at 24,999 ms -> won
    const won = stepCourier(
      state,
      {
        dtGameMs: 18_999,
        dtEndMs: 0,
        contacts: {
          grounded: true,
          fell: false,
          reachedStation: true,
          touchedPickup: null,
          passedBackup: false,
        },
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: null,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(won.phase).toBe('won')

    // Deliver at exactly 25,000 ms -> timeout wins ties
    const lost = stepCourier(
      state,
      {
        dtGameMs: 19_000,
        dtEndMs: 0,
        contacts: {
          grounded: true,
          fell: false,
          reachedStation: true,
          touchedPickup: null,
          passedBackup: false,
        },
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: null,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(lost.phase).toBe('lost')
    expect(lost.reason).toBe('timeout')
  })

  it('activates backup at 12s when primary missed and fails immediately upon passing backup', () => {
    let state = initialCourierState('playing')
    state = stepCourier(
      state,
      {
        dtGameMs: 12_000,
        dtEndMs: 0,
        contacts: {
          grounded: true,
          fell: false,
          reachedStation: false,
          touchedPickup: null,
          passedBackup: false,
        },
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: null,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(state.packageStatus).toBe('backup')

    state = stepCourier(
      state,
      {
        dtGameMs: 1350,
        dtEndMs: 0,
        contacts: {
          grounded: true,
          fell: false,
          reachedStation: false,
          touchedPickup: null,
          passedBackup: true,
        },
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: null,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(state.phase).toBe('lost')
    expect(state.packageStatus).toBe('missed')
    expect(state.reason).toBe('missed')
  })

  it('enforces 400 ms retry lock based on original press timestamp', () => {
    let state = initialCourierState('playing')
    state = stepCourier(
      state,
      {
        dtGameMs: 1000,
        dtEndMs: 0,
        contacts: {
          grounded: false,
          fell: true,
          reachedStation: false,
          touchedPickup: null,
          passedBackup: false,
        },
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: null,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(state.phase).toBe('lost')

    // Advance end screen past 400ms, but pass a press that occurred at 399ms -> rejected!
    state = stepCourier(
      state,
      {
        dtGameMs: 0,
        dtEndMs: 410,
        contacts: null,
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: 399,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(state.phase).toBe('lost')
    expect(
      toCourierHud(state, initialSteamState(), DEFAULT_COURIER_CONFIG, DEFAULT_STEAM_CONFIG, 300, level)
        .retryReady,
    ).toBe(true)

    // Fresh press at 400ms -> resets to playing!
    state = stepCourier(
      state,
      {
        dtGameMs: 0,
        dtEndMs: 10,
        contacts: null,
        startPressed: false,
        pausePressed: false,
        resumePressed: false,
        retryPressedAtEndMs: 400,
      },
      level,
      DEFAULT_COURIER_CONFIG,
    )
    expect(state.phase).toBe('playing')
    expect(state.elapsedMs).toBe(0)
  })
})
