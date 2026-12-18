import Phaser from 'phaser'

export interface ManagedGame {
  readonly game: Phaser.Game
  dispose(): void
}

export function createGame(config: Phaser.Types.Core.GameConfig): ManagedGame {
  const game = new Phaser.Game(config)
  let disposed = false

  game.events?.once(Phaser.Core.Events.DESTROY, () => {
    disposed = true
  })

  function dispose(): void {
    if (disposed) return
    disposed = true
    game.destroy(true)
  }

  return { game, dispose }
}

export function configureArcade(
  physics: Phaser.Physics.Arcade.ArcadePhysics,
): (dtMs: number) => void {
  physics.disableUpdate()
  physics.world.fixedStep = false

  return (dtMs: number): void => {
    if (Number.isFinite(dtMs) && dtMs > 0) {
      physics.world.update(0, dtMs)
    }
  }
}
