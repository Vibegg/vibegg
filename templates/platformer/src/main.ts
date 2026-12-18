import './style.css'
import Phaser from 'phaser'
import { createGame } from '@vibegg/core'
import { GAME_SIZE, PALETTE, PHYSICS_CONFIG } from './config'
import { LumenHopScene } from './scene'

const container = document.getElementById('game')
if (!container) {
  throw new Error('Missing #game mount container')
}

const scene = new LumenHopScene(container)

const handle = createGame({
  type: Phaser.AUTO,
  parent: container,
  width: GAME_SIZE.width,
  height: GAME_SIZE.height,
  backgroundColor: PALETTE.skyTopHex,
  antialias: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: PHYSICS_CONFIG.gravityY },
      debug: false,
    },
  },
  scene: [scene],
})

const dispose = (): void => {
  handle.dispose()
}

window.addEventListener('pagehide', dispose, { once: true })

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    window.removeEventListener('pagehide', dispose)
    dispose()
  })
}
