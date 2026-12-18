import './hud/hud.css';
import { bindButton } from '@vibegg/ui';
import { createHudAudio } from './hud/audio';
import {
  createParcelIconSvg,
  createPauseIconSvg,
  createPlayIconSvg,
  createSpeakerIconSvg,
  createTitleLogoSvg,
} from './hud/logo';
import type {
  HudAction,
  HudController,
  HudPhase,
  HudSoundName,
  HudView,
  LoseReason,
  OnHudAction,
  PackageStatus,
} from './hud/types';

export type {
  HudAction,
  HudController,
  HudPhase,
  HudSoundName,
  HudView,
  LoseReason,
  OnHudAction,
  PackageStatus,
} from './hud/types';

const PACKAGE_LABELS: Readonly<Record<PackageStatus, string>> = {
  waiting: 'Parcel: Waiting',
  backup: 'Parcel: Backup',
  carried: 'Parcel: Carried',
  missed: 'Parcel: Missed',
};

const PACKAGE_SHORT_LABELS: Readonly<Record<PackageStatus, string>> = {
  waiting: 'Waiting',
  backup: 'Backup',
  carried: 'Carried',
  missed: 'Missed',
};

const LOSE_REASON_TEXT: Readonly<Record<Exclude<LoseReason, null>, string>> = {
  fall: 'Fell off the rooftops',
  timeout: 'Train departed (25s limit)',
  missed: 'Missed the backup parcel',
};

function isActionAllowedInPhase(action: HudAction, phase: HudPhase): boolean {
  switch (action) {
    case 'start':
      return phase === 'menu';
    case 'pause':
      return phase === 'playing';
    case 'resume':
      return phase === 'paused';
    case 'retry':
      return phase === 'won' || phase === 'lost';
  }
}

function formatSeconds(ms: number): string {
  const clamped = Math.max(0, ms);
  return `${(clamped / 1000).toFixed(1)}s`;
}

function clampProgressPct(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.round(Math.min(1, Math.max(0, progress)) * 100);
}

export function createHud(root: HTMLElement, onAction: OnHudAction): HudController {
  const audio = createHudAudio();
  let disposed = false;

  let currentPhase: HudPhase = 'menu';

  // Root container
  const hudRoot = document.createElement('div');
  hudRoot.className = 'ts-hud';

  // --- Menu Screen (Transparent over Phaser illustration) ---
  const menuLayer = document.createElement('div');
  menuLayer.className = 'ts-menu';

  const menuTopActions = document.createElement('div');
  menuTopActions.className = 'ts-menu-top-actions';

  const menuMuteBtn = document.createElement('button');
  menuMuteBtn.type = 'button';
  menuMuteBtn.className = 'ts-btn ts-btn-icon';
  menuMuteBtn.setAttribute('aria-label', 'Mute sound');
  menuMuteBtn.setAttribute('aria-pressed', 'false');
  menuMuteBtn.appendChild(createSpeakerIconSvg(false));
  menuTopActions.appendChild(menuMuteBtn);

  const logoWrap = document.createElement('div');
  logoWrap.className = 'ts-logo-wrap';
  logoWrap.appendChild(createTitleLogoSvg());

  const menuCtaWrap = document.createElement('div');
  menuCtaWrap.className = 'ts-menu-cta-wrap';

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.className = 'ts-btn ts-btn-arcade';
  startBtn.dataset.action = 'start';
  startBtn.appendChild(createPlayIconSvg());
  const startLabel = document.createElement('span');
  startLabel.textContent = 'Start run';
  startBtn.appendChild(startLabel);

  const menuHint = document.createElement('p');
  menuHint.className = 'ts-menu-hint';
  menuHint.append(
    document.createTextNode('Hold Space or touch the lower half to jump higher'),
  );
  const sep = document.createElement('span');
  sep.className = 'ts-hint-sep';
  sep.textContent = '|';
  menuHint.appendChild(sep);
  menuHint.append(document.createTextNode('Grab a parcel. Jump with the steam.'));

  menuCtaWrap.appendChild(startBtn);
  menuCtaWrap.appendChild(menuHint);

  menuLayer.appendChild(menuTopActions);
  menuLayer.appendChild(logoWrap);
  menuLayer.appendChild(menuCtaWrap);

  // --- Playing HUD ---
  const playLayer = document.createElement('div');
  playLayer.className = 'ts-play-hud ts-hidden';

  const hudLeft = document.createElement('div');
  hudLeft.className = 'ts-hud-left';

  const timerEl = document.createElement('div');
  timerEl.className = 'ts-pill ts-timer';
  timerEl.textContent = '25.0s';

  const parcelEl = document.createElement('div');
  parcelEl.className = 'ts-pill ts-parcel-pill is-waiting';
  parcelEl.appendChild(createParcelIconSvg());
  const parcelTextEl = document.createElement('span');
  parcelTextEl.textContent = PACKAGE_LABELS.waiting;
  parcelEl.appendChild(parcelTextEl);

  const steamEl = document.createElement('div');
  steamEl.className = 'ts-pill ts-steam-pip ts-hidden';
  steamEl.textContent = 'Steam Boost';

  hudLeft.appendChild(timerEl);
  hudLeft.appendChild(parcelEl);
  hudLeft.appendChild(steamEl);

  const progressWrap = document.createElement('div');
  progressWrap.className = 'ts-progress-wrap';
  progressWrap.setAttribute('role', 'progressbar');
  progressWrap.setAttribute('aria-label', 'Route progress');
  progressWrap.setAttribute('aria-valuemin', '0');
  progressWrap.setAttribute('aria-valuemax', '100');
  progressWrap.setAttribute('aria-valuenow', '0');

  const progressTrack = document.createElement('div');
  progressTrack.className = 'ts-progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = 'ts-progress-fill';
  progressTrack.appendChild(progressFill);

  const progressLabel = document.createElement('span');
  progressLabel.className = 'ts-progress-label';
  progressLabel.textContent = '0%';

  progressWrap.appendChild(progressTrack);
  progressWrap.appendChild(progressLabel);

  const hudRight = document.createElement('div');
  hudRight.className = 'ts-hud-right';

  const playMuteBtn = document.createElement('button');
  playMuteBtn.type = 'button';
  playMuteBtn.className = 'ts-btn ts-btn-icon';
  playMuteBtn.setAttribute('aria-label', 'Mute sound');
  playMuteBtn.setAttribute('aria-pressed', 'false');
  playMuteBtn.appendChild(createSpeakerIconSvg(false));

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'ts-btn ts-btn-icon';
  pauseBtn.dataset.action = 'pause';
  pauseBtn.setAttribute('aria-label', 'Pause game');
  pauseBtn.appendChild(createPauseIconSvg());

  hudRight.appendChild(playMuteBtn);
  hudRight.appendChild(pauseBtn);

  playLayer.appendChild(hudLeft);
  playLayer.appendChild(progressWrap);
  playLayer.appendChild(hudRight);

  // --- Modal Overlay (Paused / Won / Lost) ---
  const overlayLayer = document.createElement('div');
  overlayLayer.className = 'ts-overlay ts-hidden';

  const cardEl = document.createElement('div');
  cardEl.className = 'ts-card';
  cardEl.setAttribute('role', 'dialog');
  cardEl.setAttribute('aria-modal', 'true');
  cardEl.setAttribute('aria-labelledby', 'ts-card-title');

  const cardTitle = document.createElement('h2');
  cardTitle.id = 'ts-card-title';
  cardTitle.className = 'ts-card-title';
  cardTitle.textContent = 'Paused';

  const cardSubtitle = document.createElement('p');
  cardSubtitle.className = 'ts-card-subtitle';
  cardSubtitle.textContent = '';

  const cardStats = document.createElement('div');
  cardStats.className = 'ts-card-stats';

  const statTime = document.createElement('div');
  statTime.className = 'ts-stat';
  const statTimeK = document.createElement('span');
  statTimeK.className = 'ts-stat-k';
  statTimeK.textContent = 'Time Left';
  const statTimeV = document.createElement('span');
  statTimeV.className = 'ts-stat-v';
  statTimeV.textContent = '25.0s';
  statTime.appendChild(statTimeK);
  statTime.appendChild(statTimeV);

  const statParcel = document.createElement('div');
  statParcel.className = 'ts-stat';
  const statParcelK = document.createElement('span');
  statParcelK.className = 'ts-stat-k';
  statParcelK.textContent = 'Parcel';
  const statParcelV = document.createElement('span');
  statParcelV.className = 'ts-stat-v';
  statParcelV.textContent = 'Waiting';
  statParcel.appendChild(statParcelK);
  statParcel.appendChild(statParcelV);

  const statProgress = document.createElement('div');
  statProgress.className = 'ts-stat';
  const statProgressK = document.createElement('span');
  statProgressK.className = 'ts-stat-k';
  statProgressK.textContent = 'Route';
  const statProgressV = document.createElement('span');
  statProgressV.className = 'ts-stat-v';
  statProgressV.textContent = '0%';
  statProgress.appendChild(statProgressK);
  statProgress.appendChild(statProgressV);

  cardStats.appendChild(statTime);
  cardStats.appendChild(statParcel);
  cardStats.appendChild(statProgress);

  const cardActions = document.createElement('div');
  cardActions.className = 'ts-card-actions';

  const resumeBtn = document.createElement('button');
  resumeBtn.type = 'button';
  resumeBtn.className = 'ts-btn ts-btn-arcade ts-hidden';
  resumeBtn.dataset.action = 'resume';
  resumeBtn.appendChild(createPlayIconSvg());
  const resumeLabel = document.createElement('span');
  resumeLabel.textContent = 'Resume';
  resumeBtn.appendChild(resumeLabel);

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'ts-btn ts-btn-arcade ts-hidden';
  retryBtn.dataset.action = 'retry';
  const retryLabel = document.createElement('span');
  retryLabel.textContent = 'Retry';
  retryBtn.appendChild(retryLabel);

  const overlayMuteBtn = document.createElement('button');
  overlayMuteBtn.type = 'button';
  overlayMuteBtn.className = 'ts-btn ts-btn-icon';
  overlayMuteBtn.setAttribute('aria-label', 'Mute sound');
  overlayMuteBtn.setAttribute('aria-pressed', 'false');
  overlayMuteBtn.appendChild(createSpeakerIconSvg(false));

  cardActions.appendChild(resumeBtn);
  cardActions.appendChild(retryBtn);
  cardActions.appendChild(overlayMuteBtn);

  cardEl.appendChild(cardTitle);
  cardEl.appendChild(cardSubtitle);
  cardEl.appendChild(cardStats);
  cardEl.appendChild(cardActions);
  overlayLayer.appendChild(cardEl);

  hudRoot.appendChild(menuLayer);
  hudRoot.appendChild(playLayer);
  hudRoot.appendChild(overlayLayer);
  root.appendChild(hudRoot);

  // --- Mute UI Sync ---
  const muteButtons = [menuMuteBtn, playMuteBtn, overlayMuteBtn];
  let lastRenderedMuted: boolean | null = null;

  const syncMuteButtons = (muted: boolean): void => {
    if (lastRenderedMuted === muted) return;
    lastRenderedMuted = muted;
    const label = muted ? 'Unmute sound' : 'Mute sound';
    const pressed = muted ? 'true' : 'false';
    for (const btn of muteButtons) {
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', pressed);
      btn.replaceChildren(createSpeakerIconSvg(muted));
    }
  };

  // --- Event Wiring via @vibegg/ui ---
  const cleanups: Array<() => void> = [];

  const wireInteractiveButton = (
    btn: HTMLButtonElement,
    handler: (atMs: number) => void,
  ): void => {
    cleanups.push(
      bindButton(btn, (atMs) => {
        audio.unlock();
        if (!disposed) {
          handler(atMs);
        }
      }),
    );
  };

  const dispatchAction = (action: HudAction, atMs: number): void => {
    if (!isActionAllowedInPhase(action, currentPhase)) return;
    onAction(action, atMs);
  };

  wireInteractiveButton(startBtn, (atMs) => dispatchAction('start', atMs));
  wireInteractiveButton(pauseBtn, (atMs) => dispatchAction('pause', atMs));
  wireInteractiveButton(resumeBtn, (atMs) => dispatchAction('resume', atMs));
  wireInteractiveButton(retryBtn, (atMs) => dispatchAction('retry', atMs));

  for (const muteBtn of muteButtons) {
    wireInteractiveButton(muteBtn, () => {
      const nextMuted = audio.toggleMute();
      syncMuteButtons(nextMuted);
    });
  }

  // --- Cached View State to Avoid DOM Churn ---
  let prevPhase: HudPhase | null = null;
  let prevTimeText: string | null = null;
  let prevUrgent: boolean | null = null;
  let prevPackageStatus: PackageStatus | null = null;
  let prevSteamReady: boolean | null = null;
  let prevRetryReady: boolean | null = null;
  let prevReason: LoseReason | undefined = undefined;
  let prevProgressPct: number | null = null;

  const render = (view: HudView): void => {
    if (disposed) return;

    currentPhase = view.phase;
    const timeText = formatSeconds(view.remainingMs);
    const urgent = view.remainingMs <= 5000;
    const progressPct = clampProgressPct(view.progress);

    if (prevPhase !== view.phase) {
      prevPhase = view.phase;

      menuLayer.classList.toggle('ts-hidden', view.phase !== 'menu');
      playLayer.classList.toggle('ts-hidden', view.phase !== 'playing');

      const showOverlay = view.phase === 'paused' || view.phase === 'won' || view.phase === 'lost';
      overlayLayer.classList.toggle('ts-hidden', !showOverlay);

      cardEl.classList.toggle('is-won', view.phase === 'won');
      cardEl.classList.toggle('is-lost', view.phase === 'lost');

      resumeBtn.classList.toggle('ts-hidden', view.phase !== 'paused');
      retryBtn.classList.toggle('ts-hidden', view.phase !== 'won' && view.phase !== 'lost');

      if (view.phase === 'paused') {
        cardTitle.textContent = 'Paused';
        cardSubtitle.textContent = 'Catch your breath before the train leaves.';
      } else if (view.phase === 'won') {
        cardTitle.textContent = 'Delivered';
        cardSubtitle.textContent = `Parcel reached Train Seven with ${timeText} to spare.`;
      } else if (view.phase === 'lost') {
        cardTitle.textContent = 'Run Failed';
        cardSubtitle.textContent =
          view.reason !== null ? LOSE_REASON_TEXT[view.reason] : 'Delivery incomplete.';
      }
    } else if (view.phase === 'lost' && prevReason !== view.reason) {
      cardSubtitle.textContent =
        view.reason !== null ? LOSE_REASON_TEXT[view.reason] : 'Delivery incomplete.';
    } else if (view.phase === 'won' && prevTimeText !== timeText) {
      cardSubtitle.textContent = `Parcel reached Train Seven with ${timeText} to spare.`;
    }
    prevReason = view.reason;

    if (prevTimeText !== timeText) {
      prevTimeText = timeText;
      timerEl.textContent = timeText;
      statTimeV.textContent = timeText;
    }

    if (prevUrgent !== urgent) {
      prevUrgent = urgent;
      timerEl.classList.toggle('is-urgent', urgent);
    }

    if (prevPackageStatus !== view.packageStatus) {
      prevPackageStatus = view.packageStatus;
      parcelEl.className = `ts-pill ts-parcel-pill is-${view.packageStatus}`;
      parcelTextEl.textContent = PACKAGE_LABELS[view.packageStatus];
      statParcelV.textContent = PACKAGE_SHORT_LABELS[view.packageStatus];
    }

    if (prevSteamReady !== view.steamReady) {
      prevSteamReady = view.steamReady;
      steamEl.classList.toggle('ts-hidden', !view.steamReady);
    }

    if (prevProgressPct !== progressPct) {
      prevProgressPct = progressPct;
      const pctStr = `${progressPct}%`;
      progressFill.style.width = pctStr;
      progressLabel.textContent = pctStr;
      progressWrap.setAttribute('aria-valuenow', String(progressPct));
      statProgressV.textContent = pctStr;
    }

    if (prevRetryReady !== view.retryReady) {
      prevRetryReady = view.retryReady;
      retryBtn.classList.toggle('is-locked', !view.retryReady);
      retryBtn.setAttribute('aria-disabled', view.retryReady ? 'false' : 'true');
      retryLabel.textContent = view.retryReady ? 'Retry' : 'Wait...';
    }
  };

  const sound = (name: HudSoundName): void => {
    if (disposed) return;
    audio.play(name);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const fn of cleanups) {
      fn();
    }
    cleanups.length = 0;
    audio.dispose();
    hudRoot.remove();
  };

  // Initial state render
  render({
    phase: 'menu',
    remainingMs: 25_000,
    packageStatus: 'waiting',
    steamReady: false,
    retryReady: false,
    reason: null,
    progress: 0,
  });

  return {
    render,
    sound,
    dispose,
  };
}
