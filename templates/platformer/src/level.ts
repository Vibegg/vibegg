export interface PlatformSpec {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height?: number
}

export interface ShardSpec {
  readonly x: number
  readonly y: number
}

export interface HazardSpec {
  readonly x: number
  readonly y: number
  readonly width: number
}

export interface SpringSpec {
  readonly x: number
  readonly y: number
}

export interface GoalSpec {
  readonly x: number
  readonly y: number
}

export interface LevelSpec {
  readonly worldWidth: number
  readonly defaultPlatformHeight: number
  readonly platforms: readonly PlatformSpec[]
  readonly shards: readonly ShardSpec[]
  readonly hazards: readonly HazardSpec[]
  readonly springs: readonly SpringSpec[]
  readonly goal: GoalSpec
}

export const DEFAULT_LEVEL: LevelSpec = {
  worldWidth: 3420,
  defaultPlatformHeight: 28,
  platforms: [
    // Wide, safe starting terrace so the opening jump has plenty of runway.
    { x: 40, y: 400, width: 520 },
    // First gap + low hazard introduction.
    { x: 660, y: 375, width: 320 },
    // Split route: safe lower deck or spring up to the high shard bridge.
    { x: 1090, y: 405, width: 420 },
    { x: 1290, y: 270, width: 280, height: 22 },
    // Rhythm stepping stones.
    { x: 1625, y: 365, width: 170 },
    { x: 1905, y: 330, width: 170 },
    { x: 2185, y: 370, width: 270 },
    // Final ascent into the Sun Beacon terrace.
    { x: 2565, y: 345, width: 250 },
    { x: 2920, y: 265, width: 380 },
  ],
  shards: [
    // Opening arc
    { x: 310, y: 342 },
    { x: 385, y: 318 },
    // First gap & hazard hop
    { x: 610, y: 326 },
    { x: 810, y: 312 },
    // High sky-bridge chain
    { x: 1350, y: 224 },
    { x: 1430, y: 224 },
    { x: 1510, y: 224 },
    // Stepping stones
    { x: 1710, y: 315 },
    { x: 1990, y: 280 },
    { x: 2320, y: 306 },
    // Final climb & beacon approach
    { x: 2640, y: 295 },
    { x: 2995, y: 212 },
    { x: 3065, y: 212 },
  ],
  hazards: [
    { x: 810, y: 375, width: 42 },
    { x: 1365, y: 405, width: 44 },
    { x: 2320, y: 370, width: 44 },
  ],
  springs: [
    { x: 1165, y: 405 },
    { x: 2745, y: 345 },
  ],
  goal: { x: 3180, y: 265 },
}
