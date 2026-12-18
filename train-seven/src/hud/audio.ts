import type { HudSoundName } from './types';

type AudioCtxCtor = new () => AudioContext;

function getAudioContextCtor(): AudioCtxCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioCtxCtor;
    webkitAudioContext?: AudioCtxCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export interface HudAudio {
  unlock(): void;
  play(name: HudSoundName): void;
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  toggleMute(): boolean;
  dispose(): void;
}

export function createHudAudio(): HudAudio {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let muted = false;
  let disposed = false;

  const ensureContext = (): AudioContext | null => {
    if (disposed) return null;
    if (ctx) return ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.45;
      masterGain.connect(ctx.destination);
      return ctx;
    } catch {
      ctx = null;
      masterGain = null;
      return null;
    }
  };

  const getNoiseBuffer = (audioCtx: AudioContext): AudioBuffer => {
    if (noiseBuffer && noiseBuffer.sampleRate === audioCtx.sampleRate) {
      return noiseBuffer;
    }
    const len = Math.floor(audioCtx.sampleRate * 0.25);
    const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buffer;
    return buffer;
  };

  const unlock = (): void => {
    if (disposed) return;
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {
        // Ignore autoplay rejection until next gesture
      });
    }
  };

  const onFirstGesture = (): void => {
    unlock();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true, capture: true });
  }

  const play = (name: HudSoundName): void => {
    if (disposed || muted) return;
    const audioCtx = ensureContext();
    if (!audioCtx || !masterGain) return;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
      return;
    }

    const now = audioCtx.currentTime;

    switch (name) {
      case 'step': {
        const src = audioCtx.createBufferSource();
        src.buffer = getNoiseBuffer(audioCtx);
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(900, now);
        filter.Q.setValueAtTime(1.8, now);
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(masterGain);
        src.start(now);
        src.stop(now + 0.035);
        break;
      }

      case 'jump': {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(230, now);
        osc.frequency.exponentialRampToValueAtTime(540, now + 0.11);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now);
        osc.stop(now + 0.125);
        break;
      }

      case 'pickup': {
        const notes = [587.33, 880]; // D5 -> A5 bright arcade chime
        notes.forEach((freq, idx) => {
          const t0 = now + idx * 0.06;
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(freq, t0);
          gain.gain.setValueAtTime(0.14, t0);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
          osc.connect(gain);
          gain.connect(masterGain!);
          osc.start(t0);
          osc.stop(t0 + 0.115);
        });
        break;
      }

      case 'steam': {
        const src = audioCtx.createBufferSource();
        src.buffer = getNoiseBuffer(audioCtx);
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(1400, now);
        filter.frequency.exponentialRampToValueAtTime(3200, now + 0.18);
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(masterGain);
        src.start(now);
        src.stop(now + 0.21);
        break;
      }

      case 'bell': {
        const partials = [
          { freq: 784, amp: 0.22, dur: 0.36 },
          { freq: 1174.66, amp: 0.14, dur: 0.28 },
          { freq: 1567.98, amp: 0.09, dur: 0.22 },
        ];
        for (const p of partials) {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(p.freq, now);
          gain.gain.setValueAtTime(p.amp, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + p.dur);
          osc.connect(gain);
          gain.connect(masterGain);
          osc.start(now);
          osc.stop(now + p.dur + 0.02);
        }
        break;
      }
    }
  };

  const setMuted = (next: boolean): void => {
    muted = next;
    if (masterGain && ctx) {
      masterGain.gain.setValueAtTime(muted ? 0 : 0.45, ctx.currentTime);
    }
  };

  const toggleMute = (): boolean => {
    unlock();
    setMuted(!muted);
    return muted;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onFirstGesture, { capture: true });
      window.removeEventListener('keydown', onFirstGesture, { capture: true });
    }
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
      masterGain = null;
      noiseBuffer = null;
    }
  };

  return {
    unlock,
    play,
    isMuted: () => muted,
    setMuted,
    toggleMute,
    dispose,
  };
}
