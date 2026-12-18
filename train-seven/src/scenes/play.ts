import Phaser from 'phaser'
import { configureArcade } from '@vibegg/core'
import { bindInput, type InputBuffer } from '@vibegg/input'
import {
  DEFAULT_JUMP_CONFIG,
  initialJumpState,
  stepJump,
  type JumpConfig,
  type JumpState,
} from '@vibegg/platformer'
import { createArt, type ArtRenderer } from '../art'
import { createHud, type HudController } from '../hud'
import {
  activePickupsForState,
  allowedActionsFor,
  DEFAULT_COURIER_CONFIG,
  initialCourierState,
  stepCourier,
  toCourierHud,
  type CourierConfig,
  type CourierState,
  type PhysicsContacts,
} from '../game/courier'
import {
  applySteamBoost,
  DEFAULT_STEAM_CONFIG,
  initialSteamState,
  isSteamWindowOpen,
  pauseSteamCue,
  resumeSteamCue,
  stepSteamCue,
  type SteamConfig,
  type SteamState,
} from '../game/steam'
import { computeViewport } from '../game/viewport'
import type { CourierLevel } from '../levels/courierLevel'
import type { GameAction } from '../types'

const PLAYER_WIDTH = 24
const PLAYER_HEIGHT = 46
const PLAYER_HALF_W = PLAYER_WIDTH / 2
const PLAYER_HALF_H = PLAYER_HEIGHT / 2
const PICKUP_HALF_SIZE = 16
const ROOF_COLLIDER_HEIGHT = 40
const STEP_SOUND_INTERVAL_MS = 260
const MAX_FRAME_DT_MS = 50
const ALL_ACTIONS: readonly GameAction[] = ['jump', 'start', 'pause', 'resume', 'retry']

export interface PlaySceneDeps {
  readonly level: CourierLevel
  readonly gameEl: HTMLElement
  readonly hudEl: HTMLElement
  readonly courierCfg?: CourierConfig
  readonly jumpCfg?: JumpConfig
  readonly steamCfg?: SteamConfig
}

function rectsOverlap(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number,
): boolean {
  return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1
}

export class PlayScene extends Phaser.Scene {
  private readonly level: CourierLevel
  private readonly gameEl: HTMLElement
  private readonly hudEl: HTMLElement
  private readonly courierCfg: CourierConfig
  private readonly jumpCfg: JumpConfig
  private readonly steamCfg: SteamConfig

  private art: ArtRenderer | null = null
  private hud: HudController | null = null
  private inputBuffer: InputBuffer<GameAction> | null = null
  private stepArcade: ((dtMs: number) => void) | null = null
  private playerZone: Phaser.GameObjects.Zone | null = null
  private playerBody: Phaser.Physics.Arcade.Body | null = null

  private round: CourierState = initialCourierState('menu')
  private jumpState: JumpState = initialJumpState()
  private steamState: SteamState = initialSteamState()
  private priorGrounded = true
  private endEnteredAtMs: number | null = null
  private menuStartedAtMs = 0
  private stepSoundTimerMs = 0
  private disposed = false

  constructor(deps: PlaySceneDeps) {
    super({ key: 'play' })
    this.level = deps.level
    this.gameEl = deps.gameEl
    this.hudEl = deps.hudEl
    this.courierCfg = deps.courierCfg ?? DEFAULT_COURIER_CONFIG
    this.jumpCfg = deps.jumpCfg ?? DEFAULT_JUMP_CONFIG
    this.steamCfg = deps.steamCfg ?? DEFAULT_STEAM_CONFIG
  }

  create(): void {
    this.disposed = false
    this.menuStartedAtMs = performance.now()
    this.cameras.main.setScroll(0, 0)

    // Disable automatic Arcade stepping; stepArcade runs one variable-dt step during play.
    this.stepArcade = configureArcade(this.physics)

    const roofGroup = this.physics.add.staticGroup()
    for (const roof of this.level.roofs) {
      const zone = this.add.zone(
        roof.x + roof.width / 2,
        roof.y + ROOF_COLLIDER_HEIGHT / 2,
        roof.width,
        ROOF_COLLIDER_HEIGHT,
      )
      this.physics.add.existing(zone, true)
      const body = zone.body as Phaser.Physics.Arcade.StaticBody
      body.updateFromGameObject()
      roofGroup.add(zone)
    }

    const playerZone = this.add.zone(
      this.level.playerStartX,
      this.level.playerStartY - PLAYER_HALF_H,
      PLAYER_WIDTH,
      PLAYER_HEIGHT,
    )
    this.physics.add.existing(playerZone, false)
    const playerBody = playerZone.body as Phaser.Physics.Arcade.Body
    playerBody.setAllowGravity(true)
    playerBody.setCollideWorldBounds(false)
    this.physics.add.collider(playerZone, roofGroup)

    this.playerZone = playerZone
    this.playerBody = playerBody

    this.art = createArt(this)
    this.inputBuffer = bindInput<GameAction>(ALL_ACTIONS, {
      keyTarget: window,
      pointerTarget: this.gameEl,
      visibilityTarget: document,
      keys: {
        Space: 'jump',
        ArrowUp: 'jump',
        KeyW: 'jump',
        Enter: 'start',
        Escape: ['pause', 'resume'],
        KeyP: ['pause', 'resume'],
        KeyR: 'retry',
      },
      pointerAreas: [{ action: 'jump', rect: { minX: 0, maxX: 1, minY: 0.5, maxY: 1 } }],
      blurAction: 'pause',
      getAllowed: () => allowedActionsFor(this.round.phase),
    })

    this.hud = createHud(this.hudEl, (action, atMs) => {
      this.inputBuffer?.trigger(action, atMs)
    })

    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.disposeScene, this)
    this.events.once(Phaser.Scenes.Events.DESTROY, this.disposeScene, this)

    this.resetWorldBodies()
    this.round = initialCourierState('menu')
    this.renderFrame(this.menuStartedAtMs)
  }

  override update(_time: number, delta: number): void {
    if (this.disposed) return
    const nowMs = performance.now()
    const dtMs = Math.min(Math.max(delta, 0), MAX_FRAME_DT_MS)
    this.stepSceneFrame(dtMs, nowMs)
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    if (this.disposed) return
    this.cameras.main.setSize(gameSize.width, gameSize.height)
    this.cameras.main.setScroll(0, 0)
    this.renderFrame(performance.now())
  }

  private blurFocusedHudButton(): void {
    const active = document.activeElement
    if (active instanceof HTMLElement && this.hudEl.contains(active)) {
      active.blur()
    }
  }

  private resetWorldBodies(): void {
    if (!this.playerBody) return
    this.playerBody.reset(this.level.playerStartX, this.level.playerStartY - PLAYER_HALF_H)
    this.playerBody.setVelocity(0, 0)
    this.priorGrounded = true
  }

  private resetRound(): void {
    this.round = initialCourierState('playing')
    this.jumpState = initialJumpState()
    this.steamState = initialSteamState()
    this.endEnteredAtMs = null
    this.stepSoundTimerMs = 0
    this.resetWorldBodies()
    this.inputBuffer?.cancelAll()
    this.blurFocusedHudButton()
  }

  private stepArcadeOnce(dtMs: number): PhysicsContacts {
    const body = this.playerBody!
    this.stepArcade?.(dtMs)

    const px = body.center.x
    const py = body.bottom
    const left = px - PLAYER_HALF_W
    const right = px + PLAYER_HALF_W
    const top = py - PLAYER_HEIGHT

    let touchedPickup: string | null = null
    const visiblePickups = activePickupsForState(this.round, this.level)
    for (const p of visiblePickups) {
      if (
        rectsOverlap(
          left,
          top,
          right,
          py,
          p.x - PICKUP_HALF_SIZE,
          p.y - PICKUP_HALF_SIZE,
          p.x + PICKUP_HALF_SIZE,
          p.y + PICKUP_HALF_SIZE,
        )
      ) {
        touchedPickup = p.id
        break
      }
    }

    const backup = this.level.pickups.find((p) => p.id === this.level.backupId)!
    const passedBackup = left > backup.x + PICKUP_HALF_SIZE

    return {
      grounded: dtMs > 0 ? body.blocked.down : this.priorGrounded,
      fell: py > this.level.fallY,
      reachedStation: right >= this.level.stationX,
      touchedPickup,
      passedBackup,
    }
  }

  private stepSceneFrame(dtMs: number, nowMs: number): void {
    const input = this.inputBuffer
    const body = this.playerBody
    if (!input || !body) return

    const frame = input.sample(allowedActionsFor(this.round.phase))

    if (this.round.phase === 'menu') {
      if (frame.start.pressed && !frame.start.cancelled) {
        this.resetRound()
      }
    } else if (this.round.phase === 'paused') {
      if (frame.resume.pressed && !frame.resume.cancelled) {
        this.round = stepCourier(
          this.round,
          {
            dtGameMs: 0,
            dtEndMs: 0,
            contacts: null,
            startPressed: false,
            pausePressed: false,
            resumePressed: true,
            retryPressedAtEndMs: null,
          },
          this.level,
          this.courierCfg,
        )
        this.steamState = resumeSteamCue(this.steamState, nowMs)
        this.blurFocusedHudButton()
      }
    } else if (this.round.phase === 'playing') {
      if (frame.pause.pressed && !frame.pause.cancelled) {
        const pauseAtMs =
          frame.pause.pressedAtMs !== null && Number.isFinite(frame.pause.pressedAtMs)
            ? Math.min(nowMs, frame.pause.pressedAtMs)
            : nowMs
        this.steamState = pauseSteamCue(this.steamState, pauseAtMs)
        this.round = stepCourier(
          this.round,
          {
            dtGameMs: 0,
            dtEndMs: 0,
            contacts: null,
            startPressed: false,
            pausePressed: true,
            resumePressed: false,
            retryPressedAtEndMs: null,
          },
          this.level,
          this.courierCfg,
        )
        // Clear buffered jump on pause while preserving coyote time.
        this.jumpState = { ...this.jumpState, bufferLeftMs: 0 }
        input.cancelAll()
      } else {
        const jumpOut = stepJump(
          this.jumpState,
          {
            dtMs,
            grounded: this.priorGrounded,
            jump: frame.jump,
            vy: body.velocity.y,
          },
          this.jumpCfg,
        )
        this.jumpState = jumpOut.state

        const steamOut = applySteamBoost(
          this.steamState,
          jumpOut,
          frame.jump,
          this.priorGrounded,
          this.courierCfg.autoRunVx,
          this.steamCfg,
        )
        this.steamState = steamOut.state

        if (jumpOut.launched) {
          this.hud?.sound('jump')
        }

        body.setVelocityX(steamOut.vx)
        if (steamOut.vy !== null) {
          body.setVelocityY(steamOut.vy)
        }

        const wasGrounded = this.priorGrounded
        const contacts = this.stepArcadeOnce(dtMs)
        this.priorGrounded = contacts.grounded

        if (contacts.grounded) {
          if (!wasGrounded) {
            this.hud?.sound('step')
            this.stepSoundTimerMs = 0
          } else {
            this.stepSoundTimerMs += dtMs
            if (this.stepSoundTimerMs >= STEP_SOUND_INTERVAL_MS) {
              this.stepSoundTimerMs -= STEP_SOUND_INTERVAL_MS
              this.hud?.sound('step')
            }
          }
        }

        const prevPackage = this.round.packageStatus
        this.round = stepCourier(
          this.round,
          {
            dtGameMs: dtMs,
            dtEndMs: 0,
            contacts,
            startPressed: false,
            pausePressed: false,
            resumePressed: false,
            retryPressedAtEndMs: null,
          },
          this.level,
          this.courierCfg,
        )

        if (this.round.phase === 'playing') {
          const cueTriggered = body.center.x >= this.level.steamTriggerX
          const prevCueShownAtMs = this.steamState.cueShownAtMs
          this.steamState = stepSteamCue(this.steamState, nowMs, cueTriggered)
          if (prevCueShownAtMs === null && this.steamState.cueShownAtMs !== null) {
            this.hud?.sound('steam')
          }
        }

        if (prevPackage !== 'carried' && this.round.packageStatus === 'carried') {
          this.hud?.sound('pickup')
        }
        if (this.round.phase === 'won') {
          this.hud?.sound('bell')
        }
        if (this.round.phase === 'won' || this.round.phase === 'lost') {
          this.endEnteredAtMs = nowMs
          input.cancelAll()
        }
      }
    } else {
      const retryPressedAtEndMs =
        frame.retry.pressed &&
        !frame.retry.cancelled &&
        frame.retry.pressedAtMs !== null &&
        this.endEnteredAtMs !== null
          ? frame.retry.pressedAtMs - this.endEnteredAtMs
          : null

      this.round = stepCourier(
        this.round,
        {
          dtGameMs: 0,
          dtEndMs: dtMs,
          contacts: null,
          startPressed: false,
          pausePressed: false,
          resumePressed: false,
          retryPressedAtEndMs,
        },
        this.level,
        this.courierCfg,
      )

      if (this.round.phase === 'playing') {
        this.resetRound()
      }
    }

    this.renderFrame(nowMs)
  }

  private renderFrame(nowMs: number): void {
    const body = this.playerBody
    const isMenu = this.round.phase === 'menu'
    const playerX = isMenu || !body ? this.level.playerStartX : body.center.x
    const playerY = isMenu || !body ? this.level.playerStartY : body.bottom
    const vy = isMenu || !body ? 0 : body.velocity.y
    const grounded = isMenu ? true : this.priorGrounded

    const vp = computeViewport(this.scale.width, this.scale.height, playerX)
    const timeMs = isMenu ? nowMs - this.menuStartedAtMs : this.round.elapsedMs

    this.art?.draw({
      width: vp.width,
      height: vp.height,
      scale: vp.scale,
      originX: vp.originX,
      groundY: vp.groundY,
      timeMs,
      playerX,
      playerY,
      vy,
      grounded,
      carrying: this.round.packageStatus === 'carried',
      boosted: this.steamState.flightBoostVx !== null,
      roofs: this.level.roofs,
      pickups: activePickupsForState(this.round, this.level),
      stationX: this.level.stationX,
      steamX: this.level.steamX,
      steamVisible:
        this.round.phase === 'playing' && isSteamWindowOpen(this.steamState, this.steamCfg, nowMs),
      phase: this.round.phase,
    })

    this.hud?.render(
      toCourierHud(
        this.round,
        this.steamState,
        this.courierCfg,
        this.steamCfg,
        playerX,
        this.level,
        nowMs,
      ),
    )
  }

  private disposeScene(): void {
    if (this.disposed) return
    this.disposed = true
    this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this)
    this.inputBuffer?.dispose()
    this.inputBuffer = null
    this.stepArcade = null
    this.hud?.dispose()
    this.hud = null
    this.art?.dispose()
    this.art = null
    this.playerZone?.destroy()
    this.playerZone = null
    this.playerBody = null
  }
}
