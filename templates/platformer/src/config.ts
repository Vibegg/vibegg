import { DEFAULT_JUMP_CONFIG, type JumpConfig } from '@vibegg/platformer'
import type { ScoreConfig } from './rules'

export const GAME_SIZE = {
  width: 960,
  height: 540,
} as const

export const PHYSICS_CONFIG = {
  gravityY: 1350,
  maxDtMs: 50,
  fallOutY: 620,
} as const

export const PLAYER_CONFIG = {
  startX: 140,
  width: 32,
  height: 36,
  runSpeed: 235,
} as const

export const JUMP_CONFIG: JumpConfig = {
  ...DEFAULT_JUMP_CONFIG,
}

export const SPRING_VY = -690

export const SCORE_CONFIG: ScoreConfig = {
  shardPoints: 100,
  streakStep: 2,
  maxMultiplier: 4,
  goalBonus: 500,
  perfectBonus: 300,
}

export const PALETTE = {
  skyTop: 0x10152b,
  skyTopHex: '#10152b',
  skyMid: 0x24284d,
  skyHorizon: 0x5c3758,
  moon: 0xffe4a3,
  ridgeFar: 0x1b2040,
  ridgeNear: 0x151a34,
  platformBody: 0x262d4f,
  platformShadow: 0x161b33,
  platformTop: 0xf4b65c,
  platformHighlight: 0xffe19c,
  playerBody: 0xfff3d4,
  playerGlow: 0xf8be56,
  playerVisor: 0x1a203b,
  playerEye: 0x67f5e1,
  shardOuter: 0xf8be56,
  shardInner: 0xfff5cc,
  hazardOuter: 0xef476f,
  hazardInner: 0xffb703,
  springPad: 0x5eead4,
  springBase: 0x1e3a5f,
  beaconArch: 0xf8be56,
  beaconCore: 0xfff6d1,
} as const
