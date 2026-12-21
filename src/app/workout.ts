/**
 * Guided workout timer, as pure functions of wall-clock timestamps. Nothing counts
 * ticks: elapsed time is always now − start − paused time, so the timer is right
 * after a locked screen, a background tab or a reload.
 */
import type { Block, PlannedSession } from '../engine';

export interface ActiveWorkout {
  /** The session as shown when Start was pressed (its blocks never change mid-run). */
  session: PlannedSession;
  /** ms since epoch. */
  startedAt: number;
  /** Total paused time before the current pause, in ms. */
  pausedMs: number;
  /** Set while paused. */
  pausedAt?: number;
}

export const startWorkout = (session: PlannedSession, now: number): ActiveWorkout => ({ session, startedAt: now, pausedMs: 0 });

export function pauseWorkout(w: ActiveWorkout, now: number): ActiveWorkout {
  return w.pausedAt !== undefined ? w : { ...w, pausedAt: now };
}

export function resumeWorkout(w: ActiveWorkout, now: number): ActiveWorkout {
  if (w.pausedAt === undefined) return w;
  const { pausedAt, ...rest } = w;
  return { ...rest, pausedMs: w.pausedMs + Math.max(0, now - pausedAt) };
}

/** Seconds of workout done (paused time excluded). */
export function elapsedSec(w: ActiveWorkout, now: number): number {
  const end = w.pausedAt ?? now;
  return Math.max(0, (end - w.startedAt - w.pausedMs) / 1000);
}

export interface WorkoutPosition {
  elapsedSec: number;
  totalSec: number;
  isFinished: boolean;
  /** Index of the current block (blocks.length when finished). */
  index: number;
  block?: Block;
  next?: Block;
  blockElapsedSec: number;
  blockRemainingSec: number;
  /** 1-based number of the current rep, when the block is a rep. */
  repNumber?: number;
  repCount: number;
  /** Reps fully run so far. */
  repsFinished: number;
}

export function positionAt(blocks: readonly Block[], elapsed: number): WorkoutPosition {
  const totalSec = blocks.reduce((s, b) => s + b.durationSec, 0);
  const repCount = blocks.filter((b) => b.label === 'rep').length;
  let start = 0;
  let repsBefore = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i] as Block;
    const end = start + block.durationSec;
    if (elapsed < end) {
      const isRep = block.label === 'rep';
      return {
        elapsedSec: elapsed,
        totalSec,
        isFinished: false,
        index: i,
        block,
        ...(blocks[i + 1] ? { next: blocks[i + 1] } : {}),
        blockElapsedSec: elapsed - start,
        blockRemainingSec: end - elapsed,
        ...(isRep ? { repNumber: repsBefore + 1 } : {}),
        repCount,
        repsFinished: repsBefore,
      };
    }
    if (block.label === 'rep') repsBefore += 1;
    start = end;
  }
  return {
    elapsedSec: Math.min(elapsed, totalSec),
    totalSec,
    isFinished: true,
    index: blocks.length,
    blockElapsedSec: 0,
    blockRemainingSec: 0,
    repCount,
    repsFinished: repCount,
  };
}

export type BeepKind = 'count' | 'change' | 'finish';
export interface Beep {
  atSec: number;
  kind: BeepKind;
}

const COUNTDOWN_SEC = 3;
/** A beep more than this late (screen was locked, app was closed) is not played. */
const MAX_LATE_SEC = 1;

/** All beeps of a session: 3, 2, 1 before each change, a change tone, and a finish tone. */
export function beepSchedule(blocks: readonly Block[]): Beep[] {
  const beeps: Beep[] = [];
  let boundary = 0;
  blocks.forEach((block, i) => {
    boundary += block.durationSec;
    if (block.durationSec > COUNTDOWN_SEC) {
      for (let s = COUNTDOWN_SEC; s >= 1; s -= 1) beeps.push({ atSec: boundary - s, kind: 'count' });
    }
    beeps.push({ atSec: boundary, kind: i === blocks.length - 1 ? 'finish' : 'change' });
  });
  return beeps;
}

/** Beeps due between two timer readings, skipping ones that are already too late to be useful. */
export function beepsDue(schedule: readonly Beep[], fromSec: number, toSec: number): Beep[] {
  return schedule.filter((b) => b.atSec > fromSec && b.atSec <= toSec && toSec - b.atSec <= MAX_LATE_SEC);
}

// ---- Storage -----------------------------------------------------------------------------------

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A stored workout older than this (an abandoned run) is not brought back. */
export const MAX_WORKOUT_AGE_MS = 12 * 60 * 60 * 1000;
/** Allowance for small clock corrections between saving and reading. */
const CLOCK_SLACK_MS = 60 * 1000;

function timesAreSane(w: Record<string, unknown>, now: number): boolean {
  if (!isNumber(w.startedAt) || !isNumber(w.pausedMs) || w.pausedMs < 0) return false;
  if (w.startedAt > now + CLOCK_SLACK_MS || now - w.startedAt > MAX_WORKOUT_AGE_MS) return false;
  return w.pausedAt === undefined || (isNumber(w.pausedAt) && w.pausedAt >= w.startedAt);
}

/** Reads a stored workout; anything malformed, from the future or abandoned is ignored rather than trusted. */
export function parseWorkout(json: string | null, now: number): ActiveWorkout | undefined {
  if (!json) return undefined;
  try {
    const raw: unknown = JSON.parse(json);
    if (typeof raw !== 'object' || raw === null) return undefined;
    const w = raw as Record<string, unknown>;
    const session = w.session as Record<string, unknown> | undefined;
    if (!timesAreSane(w, now)) return undefined;
    if (!session || typeof session.id !== 'string' || typeof session.date !== 'string' || !Array.isArray(session.blocks)) return undefined;
    const blocksOk = session.blocks.every(
      (b: unknown) =>
        typeof b === 'object' && b !== null && isNumber((b as Block).durationSec) && isNumber((b as Block).speedKmh) && typeof (b as Block).label === 'string',
    );
    return blocksOk ? (raw as ActiveWorkout) : undefined;
  } catch {
    return undefined;
  }
}

export interface WorkoutStore {
  load: (now: number) => ActiveWorkout | undefined;
  /** false when the browser refused to store it (full, or private browsing). */
  save: (w: ActiveWorkout) => boolean;
  clear: () => void;
}

/** Keeps the active workout in a Storage (localStorage in the app), so it survives a reload. */
export function workoutStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, key: string): WorkoutStore {
  return {
    load: (now) => {
      try {
        return parseWorkout(storage.getItem(key), now);
      } catch {
        return undefined;
      }
    },
    save: (w) => {
      try {
        storage.setItem(key, JSON.stringify(w));
        return true;
      } catch {
        return false;
      }
    },
    clear: () => {
      try {
        storage.removeItem(key);
      } catch {
        // Nothing stored to remove.
      }
    },
  };
}

/** What to put in the check-in after ending early: reps finished, or whole minutes run. */
export function endEarlyAnswers(blocks: readonly Block[], elapsed: number): { status: 'done' | 'partial'; repsDone: number; minutesDone: number } {
  const pos = positionAt(blocks, elapsed);
  const hasReps = pos.repCount > 0;
  const isDone = pos.isFinished || (hasReps && pos.repsFinished >= pos.repCount);
  return {
    status: isDone ? 'done' : 'partial',
    repsDone: Math.min(pos.repsFinished, Math.max(0, pos.repCount - 1)),
    minutesDone: Math.max(1, Math.floor(elapsed / 60)),
  };
}
