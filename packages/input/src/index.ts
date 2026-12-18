export interface ActionSample {
  readonly pressed: boolean
  readonly pressedAtMs: number | null
  readonly held: boolean
  readonly released: boolean
  readonly cancelled: boolean
}

export interface NormalizedRect {
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
}

export interface PointerArea<A extends string> {
  readonly action: A
  readonly rect: NormalizedRect
}

export interface InputBinding<A extends string> {
  readonly keyTarget: EventTarget
  readonly pointerTarget: Element
  readonly visibilityTarget?: Document
  readonly keys: Readonly<Record<string, A | readonly A[]>>
  readonly pointerAreas: readonly PointerArea<A>[]
  readonly blurAction?: A
  readonly getAllowed: () => ReadonlySet<A>
  readonly hudSelector?: string
  readonly now?: () => number
}

export interface InputBuffer<A extends string> {
  trigger(action: A, atMs: number): void
  sample(allowed: ReadonlySet<A>): Readonly<Record<A, ActionSample>>
  cancelAll(): void
  dispose(): void
}

interface ActionState {
  pressed: boolean
  pressedAtMs: number | null
  held: boolean
  released: boolean
  cancelled: boolean
}

interface KeyLikeEvent {
  code?: string
  repeat?: boolean
  target?: EventTarget | null
  timeStamp?: number
  preventDefault?: () => void
}

interface PointerLikeEvent {
  pointerId?: number
  pointerType?: string
  button?: number
  clientX?: number
  clientY?: number
  timeStamp?: number
  preventDefault?: () => void
}

function emptySample(): ActionSample {
  return {
    pressed: false,
    pressedAtMs: null,
    held: false,
    released: false,
    cancelled: false,
  }
}

export function bindInput<A extends string>(
  allActions: readonly A[],
  binding: InputBinding<A>,
): InputBuffer<A> {
  const now = binding.now ?? (() => performance.now())
  const hudSelector = binding.hudSelector ?? '#hud button, #hud [role="button"]'
  const states = new Map<A, ActionState>()
  const heldKeys = new Map<string, A>()
  const heldPointers = new Map<number, A>()
  let disposed = false

  for (const action of allActions) {
    states.set(action, {
      pressed: false,
      pressedAtMs: null,
      held: false,
      released: false,
      cancelled: false,
    })
  }

  function eventTime(e?: { timeStamp?: number }): number {
    if (typeof e?.timeStamp === 'number' && Number.isFinite(e.timeStamp) && e.timeStamp > 0) {
      return e.timeStamp
    }
    return now()
  }

  function isHudButtonTarget(target: EventTarget | null | undefined): boolean {
    if (typeof Element === 'undefined' || !(target instanceof Element)) return false
    return target.closest(hudSelector) !== null
  }

  function resolveKeyActions(code: string): readonly A[] {
    const mapped = binding.keys[code]
    if (!mapped) return []
    return Array.isArray(mapped) ? mapped : [mapped as A]
  }

  function pickAllowedAction(candidates: readonly A[], allowed: ReadonlySet<A>): A | null {
    for (const candidate of candidates) {
      if (allowed.has(candidate)) {
        return candidate
      }
    }
    return null
  }

  function markPressed(action: A, atMs: number): void {
    const st = states.get(action)
    if (!st) return
    st.pressed = true
    st.pressedAtMs = atMs
    st.held = true
    st.cancelled = false
  }

  function markReleased(action: A): void {
    const st = states.get(action)
    if (!st) return
    if (st.held) {
      st.held = false
      st.released = true
    }
  }

  function onKeyDown(raw: Event): void {
    if (disposed) return
    const e = raw as KeyLikeEvent
    if (e.repeat) return
    const code = e.code ?? ''
    const candidates = resolveKeyActions(code)
    if (candidates.length === 0) return

    if (isHudButtonTarget(e.target) && (code === 'Enter' || code === 'Space')) {
      return
    }

    const action = pickAllowedAction(candidates, binding.getAllowed())
    if (!action) return

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Escape'
    ) {
      e.preventDefault?.()
    }

    if (heldKeys.has(code)) return
    heldKeys.set(code, action)
    markPressed(action, eventTime(e))
  }

  function isActionHeld(action: A): boolean {
    for (const a of heldKeys.values()) {
      if (a === action) return true
    }
    for (const a of heldPointers.values()) {
      if (a === action) return true
    }
    return false
  }

  function onKeyUp(raw: Event): void {
    if (disposed) return
    const e = raw as KeyLikeEvent
    const code = e.code ?? ''
    const action = heldKeys.get(code)
    if (!action) return
    heldKeys.delete(code)
    if (!isActionHeld(action)) {
      markReleased(action)
    }
  }

  function matchPointerArea(
    clientX: number,
    clientY: number,
    allowed: ReadonlySet<A>,
  ): A | null {
    const rect = binding.pointerTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const nx = (clientX - rect.left) / rect.width
    const ny = (clientY - rect.top) / rect.height
    for (const area of binding.pointerAreas) {
      if (
        allowed.has(area.action) &&
        nx >= area.rect.minX &&
        nx <= area.rect.maxX &&
        ny >= area.rect.minY &&
        ny <= area.rect.maxY
      ) {
        return area.action
      }
    }
    return null
  }

  function onPointerDown(raw: Event): void {
    if (disposed) return
    const e = raw as PointerLikeEvent
    if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return
    if (typeof e.clientX !== 'number' || typeof e.clientY !== 'number') return

    const action = matchPointerArea(e.clientX, e.clientY, binding.getAllowed())
    if (!action) return

    e.preventDefault?.()
    const pointerId = e.pointerId ?? 0
    if (heldPointers.has(pointerId)) return
    heldPointers.set(pointerId, action)
    try {
      ;(
        binding.pointerTarget as Element & { setPointerCapture?: (id: number) => void }
      ).setPointerCapture?.(pointerId)
    } catch {
      // Synthetic pointer events in tests may not be active pointers.
    }
    markPressed(action, eventTime(e))
  }

  function onPointerUp(raw: Event): void {
    if (disposed) return
    const e = raw as PointerLikeEvent
    const pointerId = e.pointerId ?? 0
    const action = heldPointers.get(pointerId)
    if (!action) return
    heldPointers.delete(pointerId)
    if (!isActionHeld(action)) {
      markReleased(action)
    }
  }

  function onPointerCancel(raw: Event): void {
    if (disposed) return
    const e = raw as PointerLikeEvent
    const pointerId = e.pointerId ?? 0
    const action = heldPointers.get(pointerId)
    if (!action) return
    heldPointers.delete(pointerId)
    if (isActionHeld(action)) return
    const st = states.get(action)
    if (!st) return
    st.pressed = false
    st.pressedAtMs = null
    st.held = false
    st.released = false
    st.cancelled = true
  }

  function cancelAll(): void {
    heldKeys.clear()
    heldPointers.clear()
    for (const st of states.values()) {
      const hadActive = st.pressed || st.held
      st.pressed = false
      st.pressedAtMs = null
      st.held = false
      st.released = false
      if (hadActive) {
        st.cancelled = true
      }
    }
  }

  function onBlur(raw: Event): void {
    if (disposed) return
    const blurAction = binding.blurAction
    const shouldTriggerBlur = blurAction !== undefined && binding.getAllowed().has(blurAction)
    cancelAll()
    if (shouldTriggerBlur) {
      trigger(blurAction, eventTime(raw as { timeStamp?: number }))
    }
  }

  function onVisibilityChange(): void {
    if (disposed) return
    const doc = binding.visibilityTarget
    if (doc && doc.hidden) {
      const blurAction = binding.blurAction
      const shouldTriggerBlur = blurAction !== undefined && binding.getAllowed().has(blurAction)
      cancelAll()
      if (shouldTriggerBlur) {
        trigger(blurAction, now())
      }
    }
  }

  function trigger(action: A, atMs: number): void {
    if (disposed) return
    const st = states.get(action)
    if (!st) return
    st.pressed = true
    st.pressedAtMs = atMs
    st.cancelled = false
  }

  function sample(allowed: ReadonlySet<A>): Readonly<Record<A, ActionSample>> {
    const out = {} as Record<A, ActionSample>
    for (const action of allActions) {
      const st = states.get(action)
      if (!st) {
        out[action] = emptySample()
        continue
      }
      if (allowed.has(action)) {
        out[action] = {
          pressed: st.pressed,
          pressedAtMs: st.pressed ? st.pressedAtMs : null,
          held: st.held,
          released: st.released,
          cancelled: st.cancelled,
        }
      } else {
        out[action] = emptySample()
      }
      st.pressed = false
      st.pressedAtMs = null
      st.released = false
      st.cancelled = false
    }
    return out
  }

  binding.keyTarget.addEventListener('keydown', onKeyDown)
  binding.keyTarget.addEventListener('keyup', onKeyUp)
  binding.keyTarget.addEventListener('blur', onBlur)
  binding.pointerTarget.addEventListener('pointerdown', onPointerDown)
  binding.pointerTarget.addEventListener('pointerup', onPointerUp)
  binding.pointerTarget.addEventListener('pointercancel', onPointerCancel)
  binding.pointerTarget.addEventListener('lostpointercapture', onPointerCancel)
  binding.visibilityTarget?.addEventListener('visibilitychange', onVisibilityChange)

  function dispose(): void {
    if (disposed) return
    disposed = true
    cancelAll()
    binding.keyTarget.removeEventListener('keydown', onKeyDown)
    binding.keyTarget.removeEventListener('keyup', onKeyUp)
    binding.keyTarget.removeEventListener('blur', onBlur)
    binding.pointerTarget.removeEventListener('pointerdown', onPointerDown)
    binding.pointerTarget.removeEventListener('pointerup', onPointerUp)
    binding.pointerTarget.removeEventListener('pointercancel', onPointerCancel)
    binding.pointerTarget.removeEventListener('lostpointercapture', onPointerCancel)
    binding.visibilityTarget?.removeEventListener('visibilitychange', onVisibilityChange)
  }

  return { trigger, sample, cancelAll, dispose }
}
