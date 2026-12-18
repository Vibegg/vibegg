import { describe, expect, it } from 'vitest'
import { bindInput } from '@vibegg/input'
import { allowedActionsFor } from '../src/game/courier'
import type { GameAction, GamePhase } from '../src/types'

class FakeTarget extends EventTarget {
  readonly listenerCounts = new Map<string, number>()

  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void {
    super.addEventListener(type, listener, options)
    this.listenerCounts.set(type, (this.listenerCounts.get(type) ?? 0) + 1)
  }

  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions,
  ): void {
    super.removeEventListener(type, listener, options)
    const next = (this.listenerCounts.get(type) ?? 0) - 1
    if (next <= 0) {
      this.listenerCounts.delete(type)
    } else {
      this.listenerCounts.set(type, next)
    }
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800 }
  }
}

class FakeVisibilityDoc extends FakeTarget {
  hidden = false
}

function makeEvent(type: string, props: Record<string, unknown>) {
  const ev = new Event(type)
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(ev, key, { value, configurable: true })
  }
  return ev
}

const ALL_ACTIONS: readonly GameAction[] = ['jump', 'start', 'pause', 'resume', 'retry']

describe('bindInput', () => {
  it('handles lower-half pointer, ignores upper half, and cancels pointer without pausing', () => {
    const keyTarget = new FakeTarget()
    const pointerTarget = new FakeTarget() as FakeTarget & Element
    const phase: GamePhase = 'playing'
    const nowMs = 100

    const input = bindInput<GameAction>(ALL_ACTIONS, {
      keyTarget,
      pointerTarget,
      keys: {
        Space: 'jump',
        Enter: 'start',
        Escape: ['pause', 'resume'],
        KeyP: ['pause', 'resume'],
        KeyR: 'retry',
      },
      pointerAreas: [{ action: 'jump', rect: { minX: 0, maxX: 1, minY: 0.5, maxY: 1 } }],
      blurAction: 'pause',
      getAllowed: () => allowedActionsFor(phase),
      now: () => nowMs,
    })

    // Upper half tap is ignored
    pointerTarget.dispatchEvent(
      makeEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 150, timeStamp: 110 }),
    )
    let frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.pressed).toBe(false)

    // Lower half tap presses jump
    pointerTarget.dispatchEvent(
      makeEvent('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 650, timeStamp: 120 }),
    )
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.pressed).toBe(true)
    expect(frame.jump.pressedAtMs).toBe(120)
    expect(frame.jump.held).toBe(true)

    // pointercancel cancels jump without triggering pause
    pointerTarget.dispatchEvent(makeEvent('pointercancel', { pointerId: 2, timeStamp: 150 }))
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.cancelled).toBe(true)
    expect(frame.jump.held).toBe(false)
    expect(frame.pause.pressed).toBe(false)

    input.dispose()
  })

  it('ignores repeats, maps Escape/P by allowed set, and pauses + cancels on blur while playing', () => {
    const keyTarget = new FakeTarget()
    const pointerTarget = new FakeTarget() as FakeTarget & Element
    let phase: GamePhase = 'playing'

    const input = bindInput<GameAction>(ALL_ACTIONS, {
      keyTarget,
      pointerTarget,
      keys: {
        Space: 'jump',
        Enter: 'start',
        Escape: ['pause', 'resume'],
        KeyP: ['pause', 'resume'],
        KeyR: 'retry',
      },
      pointerAreas: [{ action: 'jump', rect: { minX: 0, maxX: 1, minY: 0.5, maxY: 1 } }],
      blurAction: 'pause',
      getAllowed: () => allowedActionsFor(phase),
      now: () => 500,
    })

    // Key repeat ignored
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'Space', repeat: true, timeStamp: 200 }))
    expect(input.sample(allowedActionsFor(phase)).jump.pressed).toBe(false)

    // Hold Space then blur -> cancels jump and fires pause
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'Space', repeat: false, timeStamp: 210 }))
    expect(input.sample(allowedActionsFor(phase)).jump.held).toBe(true)

    keyTarget.dispatchEvent(makeEvent('blur', { timeStamp: 250 }))
    const afterBlur = input.sample(allowedActionsFor(phase))
    expect(afterBlur.jump.cancelled).toBe(true)
    expect(afterBlur.jump.held).toBe(false)
    expect(afterBlur.pause.pressed).toBe(true)

    // In paused phase, Escape and KeyP map to resume
    phase = 'paused'
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'KeyP', repeat: false, timeStamp: 300 }))
    expect(input.sample(allowedActionsFor(phase)).resume.pressed).toBe(true)

    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'Escape', repeat: false, timeStamp: 320 }))
    expect(input.sample(allowedActionsFor(phase)).resume.pressed).toBe(true)

    input.dispose()
  })

  it('preserves held jump when releasing one of two keys or cancelling one of multiple sources', () => {
    const keyTarget = new FakeTarget()
    const pointerTarget = new FakeTarget() as FakeTarget & Element
    const phase: GamePhase = 'playing'

    const input = bindInput<GameAction>(ALL_ACTIONS, {
      keyTarget,
      pointerTarget,
      keys: { Space: 'jump', ArrowUp: 'jump' },
      pointerAreas: [{ action: 'jump', rect: { minX: 0, maxX: 1, minY: 0.5, maxY: 1 } }],
      getAllowed: () => allowedActionsFor(phase),
      now: () => 100,
    })

    // Hold two jump keys, release one -> jump remains held and not released
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'Space', repeat: false, timeStamp: 100 }))
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'ArrowUp', repeat: false, timeStamp: 110 }))
    let frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.held).toBe(true)

    keyTarget.dispatchEvent(makeEvent('keyup', { code: 'Space', timeStamp: 120 }))
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.held).toBe(true)
    expect(frame.jump.released).toBe(false)

    // Add a lower-half pointer, then cancel it while ArrowUp is still held -> jump stays held
    pointerTarget.dispatchEvent(
      makeEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 650, timeStamp: 130 }),
    )
    input.sample(allowedActionsFor(phase))
    pointerTarget.dispatchEvent(makeEvent('pointercancel', { pointerId: 1, timeStamp: 140 }))
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.held).toBe(true)
    expect(frame.jump.cancelled).toBe(false)

    // Release remaining key -> now jump releases
    keyTarget.dispatchEvent(makeEvent('keyup', { code: 'ArrowUp', timeStamp: 150 }))
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.jump.held).toBe(false)
    expect(frame.jump.released).toBe(true)

    input.dispose()
  })

  it('coalesces duplicate triggers in a frame and allows re-trigger after blur cancellation', () => {
    const keyTarget = new FakeTarget()
    const pointerTarget = new FakeTarget() as FakeTarget & Element
    let phase: GamePhase = 'menu'

    const input = bindInput<GameAction>(ALL_ACTIONS, {
      keyTarget,
      pointerTarget,
      keys: { Space: 'jump', Enter: 'start' },
      pointerAreas: [],
      blurAction: 'pause',
      getAllowed: () => allowedActionsFor(phase),
      now: () => 100,
    })

    // Trigger start then cancel via blur before next frame sample
    input.trigger('start', 110)
    keyTarget.dispatchEvent(makeEvent('blur', { timeStamp: 115 }))
    let frame = input.sample(allowedActionsFor(phase))
    expect(frame.start.pressed).toBe(false)
    expect(frame.start.cancelled).toBe(true)

    // Subsequent start triggers in the same frame coalesce and succeed
    input.trigger('start', 120)
    input.trigger('start', 125)
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.start.pressed).toBe(true)
    expect(frame.start.cancelled).toBe(false)

    // Same recovery path for resume in paused phase
    phase = 'paused'
    input.trigger('resume', 200)
    keyTarget.dispatchEvent(makeEvent('blur', { timeStamp: 205 }))
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.resume.pressed).toBe(false)
    expect(frame.resume.cancelled).toBe(true)

    input.trigger('resume', 220)
    frame = input.sample(allowedActionsFor(phase))
    expect(frame.resume.pressed).toBe(true)
    expect(frame.resume.cancelled).toBe(false)

    input.dispose()
  })

  it('works generically with unrelated action names for candidates, pointer areas, and blurAction', () => {
    type ShipAction = 'fire' | 'dock' | 'shield' | 'eject'
    const shipActions: readonly ShipAction[] = ['fire', 'dock', 'shield', 'eject']
    const keyTarget = new FakeTarget()
    const pointerTarget = new FakeTarget() as FakeTarget & Element
    const visibilityTarget = new FakeVisibilityDoc() as FakeVisibilityDoc & Document
    let allowed: ReadonlySet<ShipAction> = new Set<ShipAction>(['dock'])
    let nowMs = 300

    const input = bindInput<ShipAction>(shipActions, {
      keyTarget,
      pointerTarget,
      visibilityTarget,
      keys: {
        KeyF: ['fire', 'dock'],
        KeyS: 'shield',
      },
      pointerAreas: [
        { action: 'fire', rect: { minX: 0, maxX: 1, minY: 0, maxY: 1 } },
        { action: 'dock', rect: { minX: 0, maxX: 1, minY: 0, maxY: 1 } },
      ],
      blurAction: 'eject',
      getAllowed: () => allowed,
      now: () => nowMs,
    })

    // Picks 'dock' because 'fire' is not in allowed
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'KeyF', repeat: false, timeStamp: 310 }))
    let frame = input.sample(allowed)
    expect(frame.dock.pressed).toBe(true)
    expect(frame.fire.pressed).toBe(false)
    keyTarget.dispatchEvent(makeEvent('keyup', { code: 'KeyF', timeStamp: 315 }))
    input.sample(allowed)

    // Pointer selects allowed area ('dock') and ignores disallowed ('fire')
    pointerTarget.dispatchEvent(
      makeEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 320 }),
    )
    frame = input.sample(allowed)
    expect(frame.dock.pressed).toBe(true)
    expect(frame.fire.pressed).toBe(false)
    pointerTarget.dispatchEvent(makeEvent('pointerup', { pointerId: 1, timeStamp: 325 }))
    input.sample(allowed)

    // Blur does NOT fire blurAction ('eject') when 'eject' is disallowed
    keyTarget.dispatchEvent(makeEvent('blur', { timeStamp: 330 }))
    frame = input.sample(new Set<ShipAction>(shipActions))
    expect(frame.eject.pressed).toBe(false)

    // Allow 'fire', 'dock', 'eject' -> picks first allowed candidate ('fire') and triggers 'eject' on visibility hidden
    allowed = new Set<ShipAction>(['fire', 'dock', 'eject'])
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'KeyF', repeat: false, timeStamp: 340 }))
    frame = input.sample(allowed)
    expect(frame.fire.pressed).toBe(true)
    expect(frame.fire.held).toBe(true)
    expect(frame.dock.pressed).toBe(false)

    nowMs = 360
    visibilityTarget.hidden = true
    visibilityTarget.dispatchEvent(makeEvent('visibilitychange', {}))
    frame = input.sample(allowed)
    expect(frame.fire.cancelled).toBe(true)
    expect(frame.fire.held).toBe(false)
    expect(frame.eject.pressed).toBe(true)
    expect(frame.eject.pressedAtMs).toBe(360)

    // When pointer action is disallowed, pointerdown is ignored completely
    allowed = new Set<ShipAction>(['shield'])
    pointerTarget.dispatchEvent(
      makeEvent('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 370 }),
    )
    frame = input.sample(new Set<ShipAction>(shipActions))
    expect(frame.fire.pressed).toBe(false)
    expect(frame.dock.pressed).toBe(false)

    input.dispose()
  })

  it('removes all listeners on dispose and ignores subsequent events or triggers', () => {
    const keyTarget = new FakeTarget()
    const pointerTarget = new FakeTarget() as FakeTarget & Element
    const visibilityTarget = new FakeVisibilityDoc() as FakeVisibilityDoc & Document
    const allowed = new Set<GameAction>(['jump', 'pause'])

    const input = bindInput<GameAction>(ALL_ACTIONS, {
      keyTarget,
      pointerTarget,
      visibilityTarget,
      keys: { Space: 'jump' },
      pointerAreas: [{ action: 'jump', rect: { minX: 0, maxX: 1, minY: 0.5, maxY: 1 } }],
      blurAction: 'pause',
      getAllowed: () => allowed,
      now: () => 400,
    })

    expect(keyTarget.listenerCounts.size).toBeGreaterThan(0)
    expect(pointerTarget.listenerCounts.size).toBeGreaterThan(0)
    expect(visibilityTarget.listenerCounts.size).toBeGreaterThan(0)

    input.dispose()
    // Idempotent second call
    input.dispose()

    expect(keyTarget.listenerCounts.size).toBe(0)
    expect(pointerTarget.listenerCounts.size).toBe(0)
    expect(visibilityTarget.listenerCounts.size).toBe(0)

    // Events and manual triggers after dispose do nothing
    keyTarget.dispatchEvent(makeEvent('keydown', { code: 'Space', repeat: false, timeStamp: 410 }))
    pointerTarget.dispatchEvent(
      makeEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 700, timeStamp: 415 }),
    )
    input.trigger('pause', 420)

    const frame = input.sample(allowed)
    expect(frame.jump.pressed).toBe(false)
    expect(frame.jump.held).toBe(false)
    expect(frame.pause.pressed).toBe(false)
  })
})
