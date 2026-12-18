export interface ViewportMetrics {
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly originX: number
  readonly groundY: number
}

export function computeViewport(
  width: number,
  height: number,
  playerX: number,
): ViewportMetrics {
  const safeW = Math.max(1, width)
  const safeH = Math.max(1, height)
  const rawScale = Math.min(safeW / 570, safeH / 550)
  const scale = Math.min(1.65, Math.max(0.72, rawScale))
  const groundY = Math.round(safeH * 0.66)
  const originX = safeW * 0.24 - playerX * scale

  return {
    width: safeW,
    height: safeH,
    scale,
    originX,
    groundY,
  }
}
