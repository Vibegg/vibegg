import { describe, expect, it, vi } from 'vitest'
import { bindButton } from '@vibegg/ui'

class TrackedTarget extends EventTarget {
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
}

class FakeButton extends TrackedTarget {
  blurred = false
  ownerDocument: { activeElement: unknown; defaultView: TrackedTarget }

  constructor(doc: { activeElement: unknown; defaultView: TrackedTarget }) {
    super()
    this.ownerDocument = doc
  }

  blur(): void {
    this.blurred = true
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null
    }
  }

  contains(node: unknown): boolean {
    return node === this
  }
}

function makeEvent(type: string, props: Record<string, unknown> = {}) {
  const ev = new Event(type, { cancelable: true, bubbles: true })
  const stopPropagation = vi.fn()
  const preventDefault = vi.fn()
  Object.defineProperty(ev, 'stopPropagation', { value: stopPropagation, configurable: true })
  Object.defineProperty(ev, 'preventDefault', { value: preventDefault, configurable: true })
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(ev, key, { value, configurable: true })
  }
  return { ev, stopPropagation, preventDefault }
}

describe('@vibegg/ui bindButton', () => {
  it('captures reliable monotonic timestamp from pointerdown, blurs active button, and handles cancel/blur', () => {
    const win = new TrackedTarget()
    const doc = { activeElement: null as unknown, defaultView: win }
    const btn = new FakeButton(doc)
    doc.activeElement = btn

    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const presses: number[] = []
    const unbind = bindButton(btn as unknown as HTMLButtonElement, (atMs) => {
      presses.push(atMs)
    })

    // Right-click is ignored
    const rightDown = makeEvent('pointerdown', { pointerType: 'mouse', button: 2, timeStamp: 950 })
    btn.dispatchEvent(rightDown.ev)
    expect(rightDown.preventDefault).not.toHaveBeenCalled()

    // Primary pointerdown stores timestamp and prevents focus
    const down = makeEvent('pointerdown', { pointerType: 'touch', button: 0, timeStamp: 960 })
    btn.dispatchEvent(down.ev)
    expect(down.stopPropagation).toHaveBeenCalledTimes(1)
    expect(down.preventDefault).toHaveBeenCalledTimes(1)

    // Click uses pointerdown timestamp and blurs active button
    const click = makeEvent('click', { timeStamp: 990 })
    btn.dispatchEvent(click.ev)
    expect(click.stopPropagation).toHaveBeenCalledTimes(1)
    expect(btn.blurred).toBe(true)
    expect(presses).toEqual([960])

    // pointercancel clears pending timestamp so next click uses monotonic fallback
    const down2 = makeEvent('pointerdown', { pointerType: 'touch', button: 0, timeStamp: 980 })
    btn.dispatchEvent(down2.ev)
    const cancel = makeEvent('pointercancel', { timeStamp: 985 })
    btn.dispatchEvent(cancel.ev)
    expect(cancel.stopPropagation).toHaveBeenCalledTimes(1)

    nowSpy.mockReturnValue(1050)
    // Epoch-sized timeStamp is rejected in favor of performance.now()
    const click2 = makeEvent('click', { timeStamp: 1_700_000_000_000 })
    btn.dispatchEvent(click2.ev)
    expect(presses).toEqual([960, 1050])

    // Window blur clears pending pointerdown timestamp
    const down3 = makeEvent('pointerdown', { pointerType: 'mouse', button: 0, timeStamp: 1060 })
    btn.dispatchEvent(down3.ev)
    win.dispatchEvent(new Event('blur'))
    nowSpy.mockReturnValue(1100)
    const click3 = makeEvent('click', { timeStamp: 1090 })
    btn.dispatchEvent(click3.ev)
    expect(presses).toEqual([960, 1050, 1090])

    unbind()
    nowSpy.mockRestore()
  })

  it('handles keyboard Enter/Space, suppresses key repeat, and removes all listeners on cleanup', () => {
    const win = new TrackedTarget()
    const doc = { activeElement: null as unknown, defaultView: win }
    const btn = new FakeButton(doc)

    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(500)
    const presses: number[] = []
    const unbind = bindButton(btn as unknown as HTMLButtonElement, (atMs) => {
      presses.push(atMs)
    })

    // Repeated keydown is blocked
    const rep = makeEvent('keydown', { key: 'Enter', repeat: true, timeStamp: 480 })
    btn.dispatchEvent(rep.ev)
    expect(rep.preventDefault).toHaveBeenCalledTimes(1)
    expect(rep.stopPropagation).toHaveBeenCalledTimes(1)

    // Non-repeat Space captures timestamp and stops propagation
    const space = makeEvent('keydown', { key: ' ', repeat: false, timeStamp: 490 })
    btn.dispatchEvent(space.ev)
    expect(space.stopPropagation).toHaveBeenCalledTimes(1)

    const click = makeEvent('click', { timeStamp: 500 })
    btn.dispatchEvent(click.ev)
    expect(presses).toEqual([490])

    expect(btn.listenerCounts.size).toBeGreaterThan(0)
    expect(win.listenerCounts.size).toBeGreaterThan(0)

    // Cleanup removes every listener and is idempotent
    unbind()
    unbind()

    expect(btn.listenerCounts.size).toBe(0)
    expect(win.listenerCounts.size).toBe(0)

    // Click after cleanup does not fire onPress
    btn.dispatchEvent(makeEvent('click', { timeStamp: 550 }).ev)
    expect(presses).toEqual([490])

    nowSpy.mockRestore()
  })
})
