export type HudAction = 'start' | 'pause' | 'resume' | 'retry';

export type HudPhase = 'menu' | 'playing' | 'paused' | 'won' | 'lost';

export type PackageStatus = 'waiting' | 'backup' | 'carried' | 'missed';

export type LoseReason = 'fall' | 'timeout' | 'missed' | null;

export type HudSoundName = 'step' | 'jump' | 'pickup' | 'steam' | 'bell';

export interface HudView {
  phase: HudPhase;
  remainingMs: number;
  packageStatus: PackageStatus;
  steamReady: boolean;
  retryReady: boolean;
  reason: LoseReason;
  progress: number;
}

export type OnHudAction = (action: HudAction, atMs: number) => void;

export interface HudController {
  render(view: HudView): void;
  sound(name: HudSoundName): void;
  dispose(): void;
}
