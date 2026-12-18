export interface RoofSpec {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly width: number
}

export interface PickupSpec {
  readonly id: string
  readonly spawnAtMs: number
  readonly x: number
  readonly y: number
}

export interface CourierLevel {
  readonly id: string
  readonly playerStartX: number
  readonly playerStartY: number
  readonly roofs: readonly RoofSpec[]
  readonly pickups: readonly PickupSpec[]
  readonly primaryId: string
  readonly backupId: string
  readonly steamTriggerX: number
  readonly steamX: number
  readonly stationX: number
  readonly fallY: number
}

export interface LevelValidationError {
  readonly levelId: string
  readonly field: string
  readonly value: unknown
  readonly reason: string
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: LevelValidationError }

function fail(
  levelId: string,
  field: string,
  value: unknown,
  reason: string,
): ValidationResult<never> {
  return { ok: false, error: { levelId, field, value, reason } }
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function validateCourierLevel(
  raw: unknown,
  deadlineMs: number,
): ValidationResult<CourierLevel> {
  if (!raw || typeof raw !== 'object') {
    return fail('unknown', 'root', raw, 'Level must be an object')
  }
  const obj = raw as Record<string, unknown>
  const levelId = typeof obj['id'] === 'string' && obj['id'].length > 0 ? obj['id'] : ''
  if (!levelId) return fail('unknown', 'id', obj['id'], 'Missing level id')

  if (!isFiniteNum(obj['playerStartX'])) {
    return fail(levelId, 'playerStartX', obj['playerStartX'], 'Must be finite number')
  }
  if (!isFiniteNum(obj['playerStartY'])) {
    return fail(levelId, 'playerStartY', obj['playerStartY'], 'Must be finite number')
  }
  if (!isFiniteNum(obj['steamTriggerX'])) {
    return fail(levelId, 'steamTriggerX', obj['steamTriggerX'], 'Must be finite number')
  }
  if (!isFiniteNum(obj['steamX'])) {
    return fail(levelId, 'steamX', obj['steamX'], 'Must be finite number')
  }
  if (!isFiniteNum(obj['stationX']) || obj['stationX'] <= obj['playerStartX']) {
    return fail(levelId, 'stationX', obj['stationX'], 'Station must be ahead of start')
  }
  if (!isFiniteNum(obj['fallY']) || obj['fallY'] <= obj['playerStartY']) {
    return fail(levelId, 'fallY', obj['fallY'], 'fallY must be below playerStartY')
  }
  if (!Array.isArray(obj['roofs']) || obj['roofs'].length === 0) {
    return fail(levelId, 'roofs', obj['roofs'], 'At least one roof is required')
  }

  const roofIds = new Set<string>()
  const roofs: RoofSpec[] = []
  for (let i = 0; i < obj['roofs'].length; i++) {
    const r = obj['roofs'][i] as Record<string, unknown> | null
    if (!r || typeof r !== 'object') return fail(levelId, `roofs[${i}]`, r, 'Invalid roof')
    if (typeof r['id'] !== 'string' || !r['id']) {
      return fail(levelId, `roofs[${i}].id`, r['id'], 'Missing roof id')
    }
    if (roofIds.has(r['id'])) {
      return fail(levelId, `roofs[${i}].id`, r['id'], 'Duplicate roof id')
    }
    roofIds.add(r['id'])
    if (!isFiniteNum(r['x']) || !isFiniteNum(r['y']) || !isFiniteNum(r['width']) || r['width'] <= 0) {
      return fail(levelId, `roofs[${i}]`, r, 'Roof x, y, positive width required')
    }
    if (r['y'] >= obj['fallY']) {
      return fail(levelId, `roofs[${i}].y`, r['y'], 'Roof must be above fallY')
    }
    roofs.push({ id: r['id'], x: r['x'], y: r['y'], width: r['width'] })
  }

  const firstRoof = roofs[0]!
  if (obj['playerStartX'] < firstRoof.x || obj['playerStartX'] > firstRoof.x + firstRoof.width) {
    return fail(levelId, 'playerStartX', obj['playerStartX'], 'Start must sit on first roof')
  }
  const lastRoof = roofs[roofs.length - 1]!
  if (obj['stationX'] < lastRoof.x || obj['stationX'] > lastRoof.x + lastRoof.width) {
    return fail(levelId, 'stationX', obj['stationX'], 'Station must sit on final roof')
  }

  if (!Array.isArray(obj['pickups'])) {
    return fail(levelId, 'pickups', obj['pickups'], 'Pickups array required')
  }
  const pickupIds = new Set<string>()
  const pickups: PickupSpec[] = []
  for (let i = 0; i < obj['pickups'].length; i++) {
    const p = obj['pickups'][i] as Record<string, unknown> | null
    if (!p || typeof p !== 'object') return fail(levelId, `pickups[${i}]`, p, 'Invalid pickup')
    if (typeof p['id'] !== 'string' || !p['id']) {
      return fail(levelId, `pickups[${i}].id`, p['id'], 'Missing pickup id')
    }
    if (pickupIds.has(p['id'])) {
      return fail(levelId, `pickups[${i}].id`, p['id'], 'Duplicate pickup id')
    }
    pickupIds.add(p['id'])
    if (
      !isFiniteNum(p['spawnAtMs']) ||
      p['spawnAtMs'] < 0 ||
      !isFiniteNum(p['x']) ||
      !isFiniteNum(p['y'])
    ) {
      return fail(levelId, `pickups[${i}]`, p, 'Pickup needs finite spawnAtMs, x, y')
    }
    if (p['x'] <= obj['playerStartX'] || p['x'] >= obj['stationX']) {
      return fail(levelId, `pickups[${i}].x`, p['x'], 'Pickup must be between start and station')
    }
    if (p['y'] >= obj['fallY']) {
      return fail(levelId, `pickups[${i}].y`, p['y'], 'Pickup must be above fallY')
    }
    pickups.push({ id: p['id'], spawnAtMs: p['spawnAtMs'], x: p['x'], y: p['y'] })
  }

  const primaryId = obj['primaryId']
  const backupId = obj['backupId']
  if (typeof primaryId !== 'string' || !pickupIds.has(primaryId)) {
    return fail(levelId, 'primaryId', primaryId, 'Unknown primary pickup id')
  }
  if (typeof backupId !== 'string' || !pickupIds.has(backupId)) {
    return fail(levelId, 'backupId', backupId, 'Unknown backup pickup id')
  }
  if (primaryId === backupId) {
    return fail(levelId, 'backupId', backupId, 'Primary and backup IDs must differ')
  }

  const primary = pickups.find((p) => p.id === primaryId)!
  const backup = pickups.find((p) => p.id === backupId)!
  if (!(primary.spawnAtMs < backup.spawnAtMs && backup.spawnAtMs < deadlineMs)) {
    return fail(
      levelId,
      'pickups',
      { primary: primary.spawnAtMs, backup: backup.spawnAtMs },
      'Require primary.spawnAtMs < backup.spawnAtMs < deadlineMs',
    )
  }

  return {
    ok: true,
    value: {
      id: levelId,
      playerStartX: obj['playerStartX'],
      playerStartY: obj['playerStartY'],
      roofs,
      pickups,
      primaryId,
      backupId,
      steamTriggerX: obj['steamTriggerX'],
      steamX: obj['steamX'],
      stationX: obj['stationX'],
      fallY: obj['fallY'],
    },
  }
}

// Tuned 4-roof sunset route:
// - 260 px/s auto-run, ~23.9 s total to stationX=6460 (< 25,000 ms deadline).
// - Primary spawns at 6 s (runner at x=1680) at x=2020 (+340 px ahead).
// - Backup spawns at 12 s (runner at x=3240) at x=3580 (+340 px ahead).
// - Steam cue activates at x=4614 right before the 240 px elevated final gap (4680..4920).
export const RAW_TRAIN_SEVEN_LEVEL = {
  id: 'train-seven-sunset',
  playerStartX: 120,
  playerStartY: 0,
  roofs: [
    { id: 'roof-1', x: 0, y: 0, width: 390 },
    { id: 'roof-2', x: 480, y: -12, width: 1870 },
    { id: 'roof-3', x: 2475, y: 0, width: 2205 },
    { id: 'roof-4', x: 4920, y: -16, width: 1800 },
  ],
  pickups: [
    { id: 'pkg-primary', spawnAtMs: 6000, x: 2020, y: -88 },
    { id: 'pkg-backup', spawnAtMs: 12000, x: 3580, y: -76 },
  ],
  primaryId: 'pkg-primary',
  backupId: 'pkg-backup',
  steamTriggerX: 4614,
  steamX: 4680,
  stationX: 6460,
  fallY: 220,
} as const
