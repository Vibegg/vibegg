import Phaser from 'phaser'
import { configureArcade } from '@vibegg/core'
import { bindInput, type InputBuffer } from '@vibegg/input'
import { initialJumpState, stepJump, type JumpState } from '@vibegg/platformer'
import { drawBackdrop, drawPlatform, ensureTextures, TEXTURE_KEYS } from './art'
import {
  GAME_SIZE,
  JUMP_CONFIG,
  PALETTE,
  PHYSICS_CONFIG,
  PLAYER_CONFIG,
  SCORE_CONFIG,
  SPRING_VY,
} from './config'
import { createHud, type GamePhase, type HudController } from './hud'
import { DEFAULT_LEVEL, type LevelSpec } from './level'
import {
  breakStreak,
  collectShard,
  computeProgress,
  finishCourse,
  initialScoreState,
  streakMultiplier,
  type RunScoreState,
} from './rules'

type Action = 'jump' | 'start' | 'restart' | 'retry'

const ALL_ACTIONS: readonly Action[] = ['jump', 'start', 'restart', 'retry']
const READY_ACTIONS: ReadonlySet<Action> = new Set(['start'])
const PLAYING_ACTIONS: ReadonlySet<Action> = new Set(['jump', 'restart'])
const END_ACTIONS: ReadonlySet<Action> = new Set(['retry', 'restart'])
const BEST_SCORE_KEY = 'lumen-hop-best-score'

interface ShardEntity {
  readonly sprite: Phaser.Physics.Arcade.Image
  readonly baseX: number
  readonly baseY: number
  readonly phaseOffset: number
  collected: boolean
  missed: boolean
}

function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY)
    const parsed = raw ? Number(raw) : 0
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0
  } catch {
    return 0
  }
}

function saveBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(score))
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export class LumenHopScene extends Phaser.Scene {
  private readonly level: LevelSpec
  private readonly pointerTarget: Element

  private stepPhysics: (dtMs: number) => void = () => {}
  private inputBuffer: InputBuffer<Action> | null = null
  private hud: HudController | null = null
  private player!: Phaser.Physics.Arcade.Sprite
  private beacon!: Phaser.Physics.Arcade.Image
  private shards: ShardEntity[] = []

  private phase: GamePhase = 'ready'
  private jumpState: JumpState = initialJumpState()
  private scoreState: RunScoreState = initialScoreState(0)
  private bestScore = loadBestScore()
  private perfectClear = false
  private lossReason = ''
  private wasGrounded = true
  private elapsedMs = 0
  private springCooldownMs = 0
  private cleanedUp = false

  constructor(pointerTarget: Element, level: LevelSpec = DEFAULT_LEVEL) {
    super({ key: 'LumenHopScene' })
    this.pointerTarget = pointerTarget
    this.level = level
  }

  create(): void {
    this.cleanedUp = false
    ensureTextures(this)
    drawBackdrop(this, this.level.worldWidth)

    this.stepPhysics = configureArcade(this.physics)
    this.physics.world.setBounds(0, 0, this.level.worldWidth, PHYSICS_CONFIG.fallOutY + 200)

    const platforms = this.physics.add.staticGroup()
    for (const spec of this.level.platforms) {
      const height = spec.height ?? this.level.defaultPlatformHeight
      drawPlatform(this, spec, this.level.defaultPlatformHeight)
      const colliderZone = this.add.zone(
        spec.x + spec.width / 2,
        spec.y + height / 2,
        spec.width,
        height,
      )
      this.physics.add.existing(colliderZone, true)
      platforms.add(colliderZone)
    }

    const startPlatform = this.level.platforms[0]
    const startY = (startPlatform?.y ?? 400) - PLAYER_CONFIG.height / 2

    this.player = this.physics.add.sprite(PLAYER_CONFIG.startX, startY, TEXTURE_KEYS.player)
    this.player.setDepth(10)
    const playerBody = this.player.body as Phaser.Physics.Arcade.Body
    playerBody.setSize(PLAYER_CONFIG.width - 8, PLAYER_CONFIG.height - 4)
    playerBody.setOffset(4, 4)

    const shardsGroup = this.physics.add.staticGroup()
    this.shards = this.level.shards.map((spec, idx) => {
      const sprite = shardsGroup.create(
        spec.x,
        spec.y,
        TEXTURE_KEYS.shard,
      ) as Phaser.Physics.Arcade.Image
      sprite.setDepth(6)
      return {
        sprite,
        baseX: spec.x,
        baseY: spec.y,
        phaseOffset: idx * 0.65,
        collected: false,
        missed: false,
      }
    })

    const hazardsGroup = this.physics.add.staticGroup()
    for (const hazard of this.level.hazards) {
      const sprite = hazardsGroup.create(
        hazard.x,
        hazard.y - 10,
        TEXTURE_KEYS.hazard,
      ) as Phaser.Physics.Arcade.Image
      sprite.setDepth(5)
      const body = sprite.body as Phaser.Physics.Arcade.StaticBody
      body.setSize(Math.max(18, hazard.width - 12), 12)
      body.setOffset((sprite.width - Math.max(18, hazard.width - 12)) / 2, 8)
    }

    const springsGroup = this.physics.add.staticGroup()
    for (const spring of this.level.springs) {
      const sprite = springsGroup.create(
        spring.x,
        spring.y - 8,
        TEXTURE_KEYS.spring,
      ) as Phaser.Physics.Arcade.Image
      sprite.setDepth(5)
    }

    this.beacon = this.physics.add
      .staticImage(this.level.goal.x, this.level.goal.y - 44, TEXTURE_KEYS.beacon)
      .setDepth(4)

    this.physics.add.collider(this.player, platforms)
    this.physics.add.overlap(this.player, shardsGroup, (_p, shardObj) => {
      this.onCollectShard(shardObj as Phaser.Physics.Arcade.Image)
    })
    this.physics.add.overlap(this.player, hazardsGroup, () => {
      this.onLose('Touched an ember spike')
    })
    this.physics.add.overlap(this.player, springsGroup, (_p, springObj) => {
      this.onHitSpring(springObj as Phaser.Physics.Arcade.Image)
    })
    this.physics.add.overlap(this.player, this.beacon, () => {
      this.onReachGoal()
    })

    this.cameras.main.setBounds(0, 0, this.level.worldWidth, GAME_SIZE.height)
    this.cameras.main.startFollow(this.player, true, 0.14, 0.08, -220, 40)

    this.inputBuffer = bindInput<Action>(ALL_ACTIONS, {
      keyTarget: window,
      pointerTarget: this.pointerTarget,
      visibilityTarget: document,
      keys: {
        Space: 'jump',
        ArrowUp: 'jump',
        KeyW: 'jump',
        KeyR: 'restart',
        Enter: ['start', 'retry'],
      },
      pointerAreas: [{ action: 'jump', rect: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }],
      getAllowed: () => this.allowedActions(),
    })

    this.hud = createHud({
      onStart: (atMs) => this.inputBuffer?.trigger('start', atMs),
      onRestart: (atMs) => this.inputBuffer?.trigger('restart', atMs),
    })

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup())
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.cleanup())

    this.resetRun('ready')
  }

  update(_time: number, delta: number): void {
    const dtMs = Math.min(Math.max(delta, 0), PHYSICS_CONFIG.maxDtMs)
    this.elapsedMs += dtMs

    this.animateWorld()

    if (!this.inputBuffer) return
    const actions = this.inputBuffer.sample(this.allowedActions())

    if (this.phase === 'ready') {
      if (actions.start.pressed) {
        this.resetRun('playing')
      } else {
        this.syncHud('Ready')
      }
      return
    }

    if (this.phase === 'won' || this.phase === 'lost') {
      if (actions.retry.pressed || actions.restart.pressed) {
        this.resetRun('playing')
      }
      return
    }

    if (actions.restart.pressed) {
      this.resetRun('playing')
      return
    }

    const body = this.player.body as Phaser.Physics.Arcade.Body
    const groundedBefore = body.blocked.down || body.touching.down

    body.setVelocityX(PLAYER_CONFIG.runSpeed)

    const jumpStep = stepJump(
      this.jumpState,
      { dtMs, grounded: groundedBefore, jump: actions.jump, vy: body.velocity.y },
      JUMP_CONFIG,
    )
    this.jumpState = jumpStep.state
    if (jumpStep.vy !== null) {
      body.setVelocityY(jumpStep.vy)
    }
    if (jumpStep.launched) {
      this.spawnBurst(
        this.player.x,
        this.player.y + PLAYER_CONFIG.height / 2,
        PALETTE.playerGlow,
        6,
      )
    }

    this.springCooldownMs = Math.max(0, this.springCooldownMs - dtMs)
    this.stepPhysics(dtMs)

    if (this.phase !== 'playing') {
      return
    }

    if (this.player.y > PHYSICS_CONFIG.fallOutY) {
      this.onLose('Fell into the dusk')
      return
    }

    for (const item of this.shards) {
      if (!item.collected && !item.missed && item.sprite.x < this.player.x - 44) {
        item.missed = true
        this.scoreState = breakStreak(this.scoreState)
      }
    }

    const groundedNow = body.blocked.down || body.touching.down
    if (!this.wasGrounded && groundedNow) {
      this.spawnBurst(
        this.player.x,
        this.player.y + PLAYER_CONFIG.height / 2,
        PALETTE.platformHighlight,
        4,
      )
    }
    this.wasGrounded = groundedNow

    this.syncHud(groundedNow ? 'Grounded' : 'Airborne')
  }

  private allowedActions(): ReadonlySet<Action> {
    if (this.phase === 'ready') return READY_ACTIONS
    if (this.phase === 'playing') return PLAYING_ACTIONS
    return END_ACTIONS
  }

  private resetRun(nextPhase: 'ready' | 'playing'): void {
    const startPlatform = this.level.platforms[0]
    const startY = (startPlatform?.y ?? 400) - PLAYER_CONFIG.height / 2

    this.phase = nextPhase
    this.jumpState = initialJumpState()
    this.scoreState = initialScoreState(this.level.shards.length)
    this.perfectClear = false
    this.lossReason = ''
    this.springCooldownMs = 0

    const playerBody = this.player.body as Phaser.Physics.Arcade.Body
    playerBody.reset(PLAYER_CONFIG.startX, startY)
    this.player.clearTint()

    for (const item of this.shards) {
      item.collected = false
      item.missed = false
      item.sprite.enableBody(true, item.baseX, item.baseY, true, true)
    }

    this.inputBuffer?.cancelAll()
    this.cameras.main.centerOn(PLAYER_CONFIG.startX + 220, GAME_SIZE.height / 2)

    if (nextPhase === 'playing') {
      // One vertical settle tick (> 16.67ms) ensures grounded contact on frame 0.
      this.stepPhysics(20)
      playerBody.setVelocityX(PLAYER_CONFIG.runSpeed)
      this.wasGrounded = playerBody.blocked.down || playerBody.touching.down
      this.syncHud(this.wasGrounded ? 'Grounded' : 'Airborne')
    } else {
      this.wasGrounded = true
      this.syncHud('Ready')
    }
  }

  private onCollectShard(sprite: Phaser.Physics.Arcade.Image): void {
    if (this.phase !== 'playing') return
    const item = this.shards.find((entry) => entry.sprite === sprite)
    if (!item || item.collected) return

    item.collected = true
    sprite.disableBody(true, true)

    const result = collectShard(this.scoreState, SCORE_CONFIG)
    this.scoreState = result.state
    this.spawnBurst(sprite.x, sprite.y, PALETTE.shardOuter, 8)
  }

  private onHitSpring(spring: Phaser.Physics.Arcade.Image): void {
    if (this.phase !== 'playing' || this.springCooldownMs > 0) return
    const body = this.player.body as Phaser.Physics.Arcade.Body
    body.setVelocityY(SPRING_VY)
    this.jumpState = initialJumpState()
    this.springCooldownMs = 180
    this.wasGrounded = false
    this.spawnBurst(spring.x, spring.y, PALETTE.springPad, 9)

    this.tweens.add({
      targets: spring,
      scaleY: 1.45,
      duration: 90,
      yoyo: true,
      ease: 'Quad.easeOut',
    })
  }

  private onReachGoal(): void {
    if (this.phase !== 'playing') return
    const result = finishCourse(this.scoreState, SCORE_CONFIG)
    this.scoreState = result.state
    this.perfectClear = result.perfect
    this.updateBestScore(this.scoreState.score)
    this.phase = 'won'
    this.player.setVelocity(0, 0)
    this.spawnBurst(this.beacon.x, this.beacon.y, PALETTE.beaconArch, 16)
    this.syncHud('Victory')
  }

  private onLose(reason: string): void {
    if (this.phase !== 'playing') return
    this.lossReason = reason
    this.updateBestScore(this.scoreState.score)
    this.phase = 'lost'
    this.player.setVelocity(0, 0)
    this.player.setTint(PALETTE.hazardOuter)
    this.spawnBurst(this.player.x, this.player.y, PALETTE.hazardOuter, 12)
    this.syncHud('Defeated')
  }

  private updateBestScore(score: number): void {
    if (score > this.bestScore) {
      this.bestScore = score
      saveBestScore(score)
    }
  }

  private animateWorld(): void {
    const t = this.elapsedMs * 0.004
    for (const item of this.shards) {
      if (item.collected) continue
      item.sprite.y = item.baseY + Math.sin(t + item.phaseOffset) * 4
    }
    const pulse = 1 + Math.sin(t * 0.9) * 0.04
    this.beacon.setScale(pulse, pulse)
  }

  private spawnBurst(x: number, y: number, tint: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (this.elapsedMs % 7) * 0.1
      const dist = 18 + (i % 3) * 10
      const spark = this.add.image(x, y, TEXTURE_KEYS.spark).setTint(tint).setDepth(12)
      this.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist,
        alpha: 0,
        scale: 0.2,
        duration: 280,
        ease: 'Cubic.easeOut',
        onComplete: () => spark.destroy(),
      })
    }
  }

  private syncHud(status: string): void {
    const progress =
      this.phase === 'won'
        ? 1
        : computeProgress(this.player.x, PLAYER_CONFIG.startX, this.level.goal.x)

    this.hud?.render({
      phase: this.phase,
      status,
      score: this.scoreState.score,
      bestScore: this.bestScore,
      collected: this.scoreState.collected,
      totalShards: this.scoreState.totalShards,
      multiplier: streakMultiplier(this.scoreState.streak, SCORE_CONFIG),
      progress,
      perfect: this.perfectClear,
      lossReason: this.lossReason,
    })
  }

  private cleanup(): void {
    if (this.cleanedUp) return
    this.cleanedUp = true
    this.inputBuffer?.dispose()
    this.inputBuffer = null
    this.hud?.dispose()
    this.hud = null
  }
}
