import { describe, expect, it, vi } from 'vitest'

const destroySpy = vi.fn()
const onceSpy = vi.fn()
const gameCtorSpy = vi.fn()

vi.mock('phaser', () => {
  class MockGame {
    readonly config: unknown
    readonly events = { once: onceSpy }
    destroy = destroySpy

    constructor(config: unknown) {
      this.config = config
      gameCtorSpy(config)
    }
  }

  return {
    default: {
      Game: MockGame,
      Core: { Events: { DESTROY: 'destroy' } },
    },
  }
})

import type Phaser from 'phaser'
import { configureArcade, createGame } from '@vibegg/core'

describe('@vibegg/core', () => {
  it('createGame exposes game and idempotent dispose', () => {
    destroySpy.mockClear()
    onceSpy.mockClear()
    gameCtorSpy.mockClear()

    const config = { width: 800, height: 600 } as Phaser.Types.Core.GameConfig
    const handle = createGame(config)

    expect(gameCtorSpy).toHaveBeenCalledTimes(1)
    expect(gameCtorSpy).toHaveBeenCalledWith(config)
    expect(handle.game).toBeDefined()

    handle.dispose()
    handle.dispose()
    expect(destroySpy).toHaveBeenCalledTimes(1)
    expect(destroySpy).toHaveBeenCalledWith(true)
  })

  it('configureArcade disables auto-update, sets fixedStep=false, and steps without calling postUpdate', () => {
    const disableUpdate = vi.fn()
    const update = vi.fn()
    const postUpdate = vi.fn()
    const world = {
      fixedStep: true,
      update,
      postUpdate,
    }
    const physics = {
      disableUpdate,
      world,
    } as unknown as Phaser.Physics.Arcade.ArcadePhysics

    const step = configureArcade(physics)

    expect(disableUpdate).toHaveBeenCalledTimes(1)
    expect(world.fixedStep).toBe(false)

    step(16)
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(0, 16)
    expect(postUpdate).not.toHaveBeenCalled()

    // Non-positive and non-finite deltas are skipped
    step(0)
    step(-5)
    step(Number.NaN)
    step(Number.POSITIVE_INFINITY)
    expect(update).toHaveBeenCalledTimes(1)
    expect(postUpdate).not.toHaveBeenCalled()
  })
})
