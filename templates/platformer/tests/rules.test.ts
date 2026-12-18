import { describe, expect, it } from 'vitest'
import {
  breakStreak,
  collectShard,
  computeProgress,
  finishCourse,
  initialScoreState,
  streakMultiplier,
  type ScoreConfig,
} from '../src/rules'

const TEST_CFG: ScoreConfig = {
  shardPoints: 100,
  streakStep: 2,
  maxMultiplier: 4,
  goalBonus: 500,
  perfectBonus: 300,
}

describe('shard streak scoring rules', () => {
  it('scales multiplier by streak step and caps at maxMultiplier', () => {
    expect(streakMultiplier(0, TEST_CFG)).toBe(1)
    expect(streakMultiplier(1, TEST_CFG)).toBe(1)
    expect(streakMultiplier(2, TEST_CFG)).toBe(1)
    expect(streakMultiplier(3, TEST_CFG)).toBe(2)
    expect(streakMultiplier(5, TEST_CFG)).toBe(3)
    expect(streakMultiplier(7, TEST_CFG)).toBe(4)
    expect(streakMultiplier(20, TEST_CFG)).toBe(4)
  })

  it('accumulates score and resets streak when a shard is missed', () => {
    let state = initialScoreState(4)

    const s1 = collectShard(state, TEST_CFG)
    expect(s1.pointsAwarded).toBe(100)
    expect(s1.multiplier).toBe(1)
    state = s1.state

    const s2 = collectShard(state, TEST_CFG)
    expect(s2.pointsAwarded).toBe(100)
    state = s2.state

    const s3 = collectShard(state, TEST_CFG)
    expect(s3.pointsAwarded).toBe(200)
    expect(s3.multiplier).toBe(2)
    state = s3.state
    expect(state.bestStreak).toBe(3)

    state = breakStreak(state)
    expect(state.streak).toBe(0)
    expect(state.bestStreak).toBe(3)

    const s4 = collectShard(state, TEST_CFG)
    expect(s4.pointsAwarded).toBe(100)
    expect(s4.state.score).toBe(500)
  })

  it('awards goal bonus and adds perfect bonus only when all shards are collected', () => {
    let partial = initialScoreState(2)
    partial = collectShard(partial, TEST_CFG).state
    const partialEnd = finishCourse(partial, TEST_CFG)
    expect(partialEnd.perfect).toBe(false)
    expect(partialEnd.bonusAwarded).toBe(500)
    expect(partialEnd.state.score).toBe(600)

    let perfect = initialScoreState(2)
    perfect = collectShard(perfect, TEST_CFG).state
    perfect = collectShard(perfect, TEST_CFG).state
    const perfectEnd = finishCourse(perfect, TEST_CFG)
    expect(perfectEnd.perfect).toBe(true)
    expect(perfectEnd.bonusAwarded).toBe(800)
    expect(perfectEnd.state.score).toBe(1000)
  })

  it('clamps course progress between 0 and 1', () => {
    expect(computeProgress(100, 140, 1140)).toBe(0)
    expect(computeProgress(640, 140, 1140)).toBe(0.5)
    expect(computeProgress(1500, 140, 1140)).toBe(1)
  })
})
