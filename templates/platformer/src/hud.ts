import { bindButton } from '@vibegg/ui'

export type GamePhase = 'ready' | 'playing' | 'won' | 'lost'

export interface HudView {
  readonly phase: GamePhase
  readonly status: string
  readonly score: number
  readonly bestScore: number
  readonly collected: number
  readonly totalShards: number
  readonly multiplier: number
  readonly progress: number
  readonly perfect: boolean
  readonly lossReason: string
}

export interface HudHandlers {
  readonly onStart: (atMs: number) => void
  readonly onRestart: (atMs: number) => void
}

export interface HudController {
  render(view: HudView): void
  dispose(): void
}

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) {
    throw new Error(`Missing required HUD element #${id}`)
  }
  return el as T
}

export function createHud(handlers: HudHandlers): HudController {
  const scoreEl = requireEl<HTMLElement>('score')
  const shardsEl = requireEl<HTMLElement>('shards')
  const streakEl = requireEl<HTMLElement>('streak')
  const statusEl = requireEl<HTMLElement>('status')
  const progressFillEl = requireEl<HTMLElement>('progress-fill')
  const overlayEl = requireEl<HTMLElement>('overlay')
  const kickerEl = requireEl<HTMLElement>('overlay-kicker')
  const titleEl = requireEl<HTMLElement>('overlay-title')
  const subtitleEl = requireEl<HTMLElement>('overlay-subtitle')
  const hintEl = requireEl<HTMLElement>('overlay-hint')
  const startBtn = requireEl<HTMLButtonElement>('start-btn')
  const retryBtn = requireEl<HTMLButtonElement>('retry-btn')
  const restartBtn = requireEl<HTMLButtonElement>('restart-btn')

  const unbindStart = bindButton(startBtn, (atMs) => {
    startBtn.blur()
    handlers.onStart(atMs)
  })
  const unbindRetry = bindButton(retryBtn, (atMs) => {
    retryBtn.blur()
    handlers.onRestart(atMs)
  })
  const unbindRestart = bindButton(restartBtn, (atMs) => {
    restartBtn.blur()
    handlers.onRestart(atMs)
  })

  let lastScore = ''
  let lastShards = ''
  let lastStreak = ''
  let lastStatus = ''
  let lastProgress = ''
  let lastPhase: GamePhase | null = null
  let lastSummary = ''

  function render(view: HudView): void {
    const scoreText = String(view.score)
    if (scoreText !== lastScore) {
      scoreEl.textContent = scoreText
      lastScore = scoreText
    }

    const shardsText = `${view.collected}/${view.totalShards}`
    if (shardsText !== lastShards) {
      shardsEl.textContent = shardsText
      lastShards = shardsText
    }

    const streakText = `x${view.multiplier}`
    if (streakText !== lastStreak) {
      streakEl.textContent = streakText
      lastStreak = streakText
    }

    if (view.status !== lastStatus) {
      statusEl.textContent = view.status
      lastStatus = view.status
    }

    const progressText = `${Math.round(view.progress * 100)}%`
    if (progressText !== lastProgress) {
      progressFillEl.style.width = progressText
      lastProgress = progressText
    }

    const summaryKey = `${view.phase}|${view.score}|${view.bestScore}|${view.collected}|${view.perfect}|${view.lossReason}`
    if (view.phase !== lastPhase || summaryKey !== lastSummary) {
      lastPhase = view.phase
      lastSummary = summaryKey

      if (view.phase === 'playing') {
        overlayEl.hidden = true
        startBtn.hidden = true
        retryBtn.hidden = true
        return
      }

      overlayEl.hidden = false
      if (view.phase === 'ready') {
        kickerEl.textContent = 'Phaser Arcade Platformer'
        titleEl.textContent = 'Lumen Hop'
        subtitleEl.textContent = 'Chain sun shards across dusk terraces and reach the Sun Beacon.'
        hintEl.textContent = 'Space or Tap to jump · Hold for a higher arc · R to restart'
        startBtn.hidden = false
        retryBtn.hidden = true
      } else if (view.phase === 'won') {
        kickerEl.textContent = view.perfect ? 'Perfect Clear' : 'Course Complete'
        titleEl.textContent = 'Beacon Reached!'
        subtitleEl.textContent = `Score ${view.score} · Best ${view.bestScore} · Shards ${view.collected}/${view.totalShards}`
        hintEl.textContent = 'Press Enter, R, or Play Again for another run'
        startBtn.hidden = true
        retryBtn.hidden = false
      } else {
        kickerEl.textContent = 'Run Ended'
        titleEl.textContent = view.lossReason || 'Into the Dusk'
        subtitleEl.textContent = `Score ${view.score} · Best ${view.bestScore} · Shards ${view.collected}/${view.totalShards}`
        hintEl.textContent = 'Press Enter, R, or Play Again to retry'
        startBtn.hidden = true
        retryBtn.hidden = false
      }
    }
  }

  function dispose(): void {
    unbindStart()
    unbindRetry()
    unbindRestart()
  }

  return { render, dispose }
}
