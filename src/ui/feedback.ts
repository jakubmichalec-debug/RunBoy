/**
 * Beeps (Web Audio), vibration and the screen wake lock for the guided workout.
 * All of these are best effort: a phone without one of them still runs the timer.
 */
import { useEffect, useState } from 'react';
import type { BeepKind } from '../app/workout';

interface AudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface WakeLockNavigator {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
}

const TONES: Record<BeepKind, { hz: number; sec: number }[]> = {
  count: [{ hz: 880, sec: 0.12 }],
  change: [{ hz: 1320, sec: 0.4 }],
  finish: [
    { hz: 1320, sec: 0.25 },
    { hz: 1760, sec: 0.5 },
  ],
};

const VIBRATION: Record<BeepKind, number | number[]> = {
  count: 60,
  change: [250, 80, 250],
  finish: [400, 100, 400],
};

export interface Beeper {
  /** Must be called from a tap (Start, Resume): phones only allow sound after a user gesture. */
  unlock: () => void;
  play: (kind: BeepKind) => void;
  /** Whether sound can play now (false after a reload until the next tap). */
  isReady: () => boolean;
}

export function createBeeper(): Beeper {
  let ctx: AudioContext | undefined;

  const context = (): AudioContext | undefined => {
    if (ctx) return ctx;
    const w = window as unknown as AudioWindow;
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    ctx = Ctor ? new Ctor() : undefined;
    return ctx;
  };

  return {
    isReady: () => ctx?.state === 'running',
    unlock: () => {
      const c = context();
      if (!c) return;
      // Safari moves the context to 'interrupted' after a screen lock or a call, not only 'suspended'.
      if (c.state !== 'running') void c.resume();
      // A silent buffer started inside the tap unlocks audio on iOS.
      const source = c.createBufferSource();
      source.buffer = c.createBuffer(1, 1, 22050);
      source.connect(c.destination);
      source.start(0);
    },
    play: (kind) => {
      navigator.vibrate?.(VIBRATION[kind]);
      const c = context();
      if (!c || c.state !== 'running') return;
      let at = c.currentTime;
      for (const tone of TONES[kind]) {
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = 'square';
        osc.frequency.value = tone.hz;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.35, at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + tone.sec);
        osc.connect(gain).connect(c.destination);
        osc.start(at);
        osc.stop(at + tone.sec + 0.02);
        at += tone.sec + 0.05;
      }
    },
  };
}

/**
 * Keeps the screen on while `isActive`. The browser drops the lock when the page is
 * hidden, so it is asked for again each time the page becomes visible.
 */
export function useWakeLock(isActive: boolean): boolean {
  const [isHeld, setIsHeld] = useState(false);

  useEffect(() => {
    const nav = navigator as Navigator & WakeLockNavigator;
    if (!isActive || !nav.wakeLock) return undefined;
    let sentinel: WakeLockSentinel | undefined;
    let isRequesting = false;
    let isCancelled = false;

    const acquire = async () => {
      // One request at a time: the mount call and a visibility change must not both take a lock.
      if (isRequesting || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      isRequesting = true;
      try {
        const lock = await nav.wakeLock?.request('screen');
        if (!lock) return;
        if (isCancelled) {
          void lock.release();
          return;
        }
        sentinel = lock;
        setIsHeld(true);
        lock.addEventListener('release', () => {
          if (sentinel === lock) setIsHeld(false);
        });
      } catch {
        // Refused (low battery mode, or not allowed here): the timer still works from timestamps.
        setIsHeld(false);
      } finally {
        isRequesting = false;
      }
    };

    void acquire();
    const onVisible = () => void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isCancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release();
      setIsHeld(false);
    };
  }, [isActive]);

  return isHeld;
}
