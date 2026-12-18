import Phaser from 'phaser'
import { GAME_SIZE, PALETTE, PLAYER_CONFIG } from './config'
import type { PlatformSpec } from './level'

export const TEXTURE_KEYS = {
  player: 'lumen-player',
  shard: 'lumen-shard',
  hazard: 'lumen-hazard',
  spring: 'lumen-spring',
  beacon: 'lumen-beacon',
  spark: 'lumen-spark',
} as const

export function ensureTextures(scene: Phaser.Scene): void {
  if (!scene.textures.exists(TEXTURE_KEYS.player)) {
    const g = scene.add.graphics()
    const w = PLAYER_CONFIG.width
    const h = PLAYER_CONFIG.height
    g.fillStyle(PALETTE.playerGlow, 0.25)
    g.fillRoundedRect(0, 2, w, h - 2, 12)
    g.fillStyle(PALETTE.playerBody, 1)
    g.fillRoundedRect(3, 4, w - 6, h - 6, 10)
    // Visor & glowing eyes facing right
    g.fillStyle(PALETTE.playerVisor, 1)
    g.fillRoundedRect(10, 10, 17, 11, 5)
    g.fillStyle(PALETTE.playerEye, 1)
    g.fillCircle(16, 15, 2.3)
    g.fillCircle(23, 15, 2.3)
    // Top crest highlight
    g.fillStyle(PALETTE.playerGlow, 1)
    g.fillRoundedRect(9, 1, 14, 5, 3)
    g.generateTexture(TEXTURE_KEYS.player, w, h)
    g.destroy()
  }

  if (!scene.textures.exists(TEXTURE_KEYS.shard)) {
    const g = scene.add.graphics()
    g.fillStyle(PALETTE.shardOuter, 0.26)
    g.fillCircle(12, 12, 11)
    g.fillStyle(PALETTE.shardOuter, 1)
    g.beginPath()
    g.moveTo(12, 2)
    g.lineTo(21, 12)
    g.lineTo(12, 22)
    g.lineTo(3, 12)
    g.closePath()
    g.fillPath()
    g.fillStyle(PALETTE.shardInner, 1)
    g.beginPath()
    g.moveTo(12, 6)
    g.lineTo(16, 12)
    g.lineTo(12, 18)
    g.lineTo(8, 12)
    g.closePath()
    g.fillPath()
    g.generateTexture(TEXTURE_KEYS.shard, 24, 24)
    g.destroy()
  }

  if (!scene.textures.exists(TEXTURE_KEYS.hazard)) {
    const g = scene.add.graphics()
    const spikes = 3
    const spikeW = 14
    for (let i = 0; i < spikes; i += 1) {
      const ox = i * spikeW
      g.fillStyle(PALETTE.hazardOuter, 1)
      g.fillTriangle(ox + 1, 20, ox + spikeW / 2, 2, ox + spikeW - 1, 20)
      g.fillStyle(PALETTE.hazardInner, 0.9)
      g.fillTriangle(ox + 4, 20, ox + spikeW / 2, 8, ox + spikeW - 4, 20)
    }
    g.generateTexture(TEXTURE_KEYS.hazard, spikes * spikeW, 20)
    g.destroy()
  }

  if (!scene.textures.exists(TEXTURE_KEYS.spring)) {
    const g = scene.add.graphics()
    g.fillStyle(PALETTE.springBase, 1)
    g.fillRoundedRect(4, 8, 36, 8, 3)
    g.fillStyle(PALETTE.springPad, 1)
    g.fillRoundedRect(0, 2, 44, 7, 4)
    g.fillStyle(0xffffff, 0.7)
    g.fillRoundedRect(8, 4, 28, 2, 1)
    g.generateTexture(TEXTURE_KEYS.spring, 44, 16)
    g.destroy()
  }

  if (!scene.textures.exists(TEXTURE_KEYS.beacon)) {
    const g = scene.add.graphics()
    g.fillStyle(PALETTE.beaconArch, 0.18)
    g.fillCircle(28, 34, 26)
    g.fillStyle(PALETTE.beaconArch, 1)
    g.fillRoundedRect(10, 12, 36, 76, 18)
    g.fillStyle(PALETTE.skyTop, 1)
    g.fillRoundedRect(17, 20, 22, 68, 11)
    g.fillStyle(PALETTE.beaconCore, 0.95)
    g.fillEllipse(28, 48, 14, 34)
    g.fillStyle(PALETTE.beaconArch, 1)
    g.fillRoundedRect(4, 80, 48, 8, 4)
    g.generateTexture(TEXTURE_KEYS.beacon, 56, 88)
    g.destroy()
  }

  if (!scene.textures.exists(TEXTURE_KEYS.spark)) {
    const g = scene.add.graphics()
    g.fillStyle(0xffffff, 1)
    g.fillCircle(5, 5, 4)
    g.generateTexture(TEXTURE_KEYS.spark, 10, 10)
    g.destroy()
  }
}

export function drawBackdrop(scene: Phaser.Scene, worldWidth: number): void {
  const sky = scene.add.graphics().setScrollFactor(0).setDepth(-30)
  sky.fillGradientStyle(
    PALETTE.skyTop,
    PALETTE.skyTop,
    PALETTE.skyMid,
    PALETTE.skyHorizon,
    1,
  )
  sky.fillRect(0, 0, GAME_SIZE.width, GAME_SIZE.height)

  // Glowing dusk sun/moon
  sky.fillStyle(PALETTE.moon, 0.12)
  sky.fillCircle(760, 115, 72)
  sky.fillStyle(PALETTE.moon, 0.25)
  sky.fillCircle(760, 115, 46)
  sky.fillStyle(PALETTE.moon, 0.95)
  sky.fillCircle(760, 115, 28)

  // Deterministic starfield (no RNG needed)
  const stars = scene.add.graphics().setScrollFactor(0.06).setDepth(-25)
  for (let i = 0; i < 42; i += 1) {
    const sx = (i * 197 + 43) % (GAME_SIZE.width + 260)
    const sy = (i * 89 + 21) % 240
    const r = i % 5 === 0 ? 2 : 1.2
    stars.fillStyle(0xfff6dc, i % 3 === 0 ? 0.85 : 0.45)
    stars.fillCircle(sx, sy, r)
  }

  // Far parallax mountains
  const far = scene.add.graphics().setScrollFactor(0.18).setDepth(-20)
  far.fillStyle(PALETTE.ridgeFar, 0.92)
  const farSpan = Math.ceil(worldWidth * 0.25) + GAME_SIZE.width
  far.beginPath()
  far.moveTo(0, GAME_SIZE.height)
  for (let x = 0; x <= farSpan; x += 140) {
    const peak = 330 + ((x * 37) % 90)
    far.lineTo(x, peak)
  }
  far.lineTo(farSpan, GAME_SIZE.height)
  far.closePath()
  far.fillPath()

  // Near parallax ridges
  const near = scene.add.graphics().setScrollFactor(0.36).setDepth(-15)
  near.fillStyle(PALETTE.ridgeNear, 0.96)
  const nearSpan = Math.ceil(worldWidth * 0.45) + GAME_SIZE.width
  near.beginPath()
  near.moveTo(0, GAME_SIZE.height)
  for (let x = 0; x <= nearSpan; x += 120) {
    const peak = 395 + ((x * 53) % 75)
    near.lineTo(x, peak)
  }
  near.lineTo(nearSpan, GAME_SIZE.height)
  near.closePath()
  near.fillPath()
}

export function drawPlatform(
  scene: Phaser.Scene,
  spec: PlatformSpec,
  defaultHeight: number,
): void {
  const height = spec.height ?? defaultHeight
  const g = scene.add.graphics().setDepth(-5)
  // Underside depth
  g.fillStyle(PALETTE.platformShadow, 0.95)
  g.fillRoundedRect(spec.x, spec.y + 6, spec.width, height + 6, 8)
  // Main stone body
  g.fillStyle(PALETTE.platformBody, 1)
  g.fillRoundedRect(spec.x, spec.y, spec.width, height, 8)
  // Warm dusk-lit top rim
  g.fillStyle(PALETTE.platformTop, 1)
  g.fillRoundedRect(spec.x + 2, spec.y, spec.width - 4, 6, 4)
  g.fillStyle(PALETTE.platformHighlight, 0.85)
  g.fillRoundedRect(spec.x + 8, spec.y + 1, Math.max(12, spec.width - 16), 2, 1)
  // Subtle geometric accent dots
  g.fillStyle(PALETTE.platformTop, 0.35)
  for (let rx = spec.x + 22; rx < spec.x + spec.width - 18; rx += 46) {
    g.fillCircle(rx, spec.y + height * 0.58, 2.2)
  }
}
