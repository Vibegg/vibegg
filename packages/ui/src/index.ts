export function bindButton(
  button: HTMLButtonElement,
  onPress: (atMs: number) => void,
): () => void {
  let disposed = false
  let lastTimestampMs = 0
  let pendingPressAtMs: number | null = null

  const doc = button.ownerDocument ?? (typeof document !== 'undefined' ? document : null)
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null)

  function currentNow(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  function nextMonotonicMs(e?: { timeStamp?: number }): number {
    const now = currentNow()
    const ts = e?.timeStamp
    const raw =
      typeof ts === 'number' &&
      Number.isFinite(ts) &&
      ts > 0 &&
      ts < 1e12 &&
      ts <= now + 1000
        ? ts
        : now
    lastTimestampMs = raw > lastTimestampMs ? raw : lastTimestampMs
    return lastTimestampMs
  }

  const stopBubble = (e: Event): void => {
    e.stopPropagation()
  }

  const onPointerDown = (e: Event): void => {
    if (disposed) return
    const pe = e as PointerEvent
    pe.stopPropagation()
    if (pe.pointerType === 'mouse' && pe.button !== undefined && pe.button !== 0) return
    // Prevent mouse/touch click from leaving focus on buttons during gameplay.
    pe.preventDefault()
    pendingPressAtMs = nextMonotonicMs(pe)
  }

  const onPointerCancel = (e: Event): void => {
    if (disposed) return
    e.stopPropagation()
    pendingPressAtMs = null
  }

  const onKeyDown = (e: Event): void => {
    if (disposed) return
    const ke = e as KeyboardEvent
    if (ke.repeat) {
      ke.preventDefault()
      ke.stopPropagation()
      return
    }
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.stopPropagation()
      if (pendingPressAtMs === null) {
        pendingPressAtMs = nextMonotonicMs(ke)
      }
    }
  }

  const onButtonBlur = (): void => {
    pendingPressAtMs = null
  }

  const onClick = (e: Event): void => {
    if (disposed) return
    const me = e as MouseEvent
    me.stopPropagation()
    const pressAtMs = pendingPressAtMs ?? nextMonotonicMs(me)
    pendingPressAtMs = null
    if (doc && doc.activeElement === button) {
      button.blur()
    }
    onPress(pressAtMs)
  }

  const onWindowPointerUp = (e: Event): void => {
    if (pendingPressAtMs === null) return
    const target = e.target
    const inside =
      target === button ||
      (typeof Node !== 'undefined' && target instanceof Node && button.contains(target))
    if (!inside) {
      pendingPressAtMs = null
    }
  }

  const onWindowBlur = (): void => {
    pendingPressAtMs = null
  }

  button.addEventListener('pointerdown', onPointerDown)
  button.addEventListener('pointerup', stopBubble)
  button.addEventListener('pointercancel', onPointerCancel)
  button.addEventListener('mousedown', stopBubble)
  button.addEventListener('touchstart', stopBubble, { passive: true })
  button.addEventListener('keydown', onKeyDown)
  button.addEventListener('blur', onButtonBlur)
  button.addEventListener('click', onClick)

  if (win) {
    win.addEventListener('pointerup', onWindowPointerUp, { passive: true })
    win.addEventListener('blur', onWindowBlur)
  }

  return (): void => {
    if (disposed) return
    disposed = true
    pendingPressAtMs = null
    button.removeEventListener('pointerdown', onPointerDown)
    button.removeEventListener('pointerup', stopBubble)
    button.removeEventListener('pointercancel', onPointerCancel)
    button.removeEventListener('mousedown', stopBubble)
    button.removeEventListener('touchstart', stopBubble)
    button.removeEventListener('keydown', onKeyDown)
    button.removeEventListener('blur', onButtonBlur)
    button.removeEventListener('click', onClick)
    if (win) {
      win.removeEventListener('pointerup', onWindowPointerUp)
      win.removeEventListener('blur', onWindowBlur)
    }
  }
}
