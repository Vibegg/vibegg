import Phaser from 'phaser'
import { createGame } from '@vibegg/core'
import { DEFAULT_COURIER_CONFIG } from './game/courier'
import {
  RAW_TRAIN_SEVEN_LEVEL,
  validateCourierLevel,
  type CourierLevel,
} from './levels/courierLevel'
import { PlayScene } from './scenes/play'

export interface MountOptions {
  readonly gameEl: HTMLElement
  readonly hudEl: HTMLElement
  readonly level: CourierLevel
}

export function mountReleaseGame(opts: MountOptions): () => void {
  const scene = new PlayScene({
    level: opts.level,
    gameEl: opts.gameEl,
    hudEl: opts.hudEl,
  })

  const { dispose } = createGame({
    type: Phaser.AUTO,
    parent: opts.gameEl,
    backgroundColor: '#1a1026',
    width: opts.gameEl.clientWidth || window.innerWidth,
    height: opts.gameEl.clientHeight || window.innerHeight,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.NO_CENTER,
    },
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 1400 },
        debug: false,
      },
    },
    scene: [scene],
  })

  return dispose
}

const validated = validateCourierLevel(
  RAW_TRAIN_SEVEN_LEVEL,
  DEFAULT_COURIER_CONFIG.deadlineMs,
)
if (!validated.ok) {
  throw new Error(
    `Invalid level ${validated.error.levelId}.${validated.error.field}: ${validated.error.reason}`,
  )
}

const gameEl = document.querySelector<HTMLElement>('#game')
const hudEl = document.querySelector<HTMLElement>('#hud')

if (!gameEl || !hudEl) {
  throw new Error('Missing #game or #hud container inside #app')
}

const disposeGame = mountReleaseGame({
  gameEl,
  hudEl,
  level: validated.value,
})

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeGame()
  })
}
