export interface ScoreConfig {
  readonly shardPoints: number
  readonly streakStep: number
  readonly maxMultiplier: number
  readonly goalBonus: number
  readonly perfectBonus: number
}

export interface RunScoreState {
  readonly collected: number
  readonly totalShards: number
  readonly streak: number
  readonly bestStreak: number
  readonly score: number
}

export interface CollectShardResult {
  readonly state: RunScoreState
  readonly pointsAwarded: number
  readonly multiplier: number
}

export interface FinishCourseResult {
  readonly state: RunScoreState
  readonly bonusAwarded: number
  readonly perfect: boolean
}

export function initialScoreState(totalShards: number): RunScoreState {
  return {
    collected: 0,
    totalShards: Math.max(0, totalShards),
    streak: 0,
    bestStreak: 0,
    score: 0,
  }
}

export function streakMultiplier(streak: number, cfg: ScoreConfig): number {
  if (streak <= 1) return 1
  const step = Math.max(1, cfg.streakStep)
  const raw = 1 + Math.floor((streak - 1) / step)
  return Math.min(Math.max(1, cfg.maxMultiplier), raw)
}

export function collectShard(state: RunScoreState, cfg: ScoreConfig): CollectShardResult {
  const streak = state.streak + 1
  const multiplier = streakMultiplier(streak, cfg)
  const pointsAwarded = cfg.shardPoints * multiplier
  return {
    state: {
      collected: state.collected + 1,
      totalShards: state.totalShards,
      streak,
      bestStreak: Math.max(state.bestStreak, streak),
      score: state.score + pointsAwarded,
    },
    pointsAwarded,
    multiplier,
  }
}

export function breakStreak(state: RunScoreState): RunScoreState {
  if (state.streak === 0) return state
  return {
    ...state,
    streak: 0,
  }
}

export function finishCourse(state: RunScoreState, cfg: ScoreConfig): FinishCourseResult {
  const perfect = state.totalShards > 0 && state.collected >= state.totalShards
  const bonusAwarded = cfg.goalBonus + (perfect ? cfg.perfectBonus : 0)
  return {
    state: {
      ...state,
      score: state.score + bonusAwarded,
    },
    bonusAwarded,
    perfect,
  }
}

export function computeProgress(playerX: number, startX: number, goalX: number): number {
  const span = goalX - startX
  if (span <= 0) return 1
  return Math.min(1, Math.max(0, (playerX - startX) / span))
}
