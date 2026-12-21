import {
  COOLDOWN_KMH,
  COOLDOWN_SEC,
  DEFAULT_EASY_SPEED_KMH,
  DEFAULT_INCLINE_PCT,
  RECOVERY_RUN_KMH,
  RECOVERY_RUN_MIN,
  REP_RECOVERY_KMH,
  RUNNING_TYPES,
  STRIDE_COUNT,
  STRIDE_SEC,
  STRIDE_WALK_SEC,
  WALK_KMH,
  WARMUP_KMH,
  WARMUP_SEC,
} from './constants';
import { ladderLevel } from './ladder';
import type { Block, BlockLabel, PlannedSession, ProgressionState, SessionType, Settings } from './types';

export interface BuildSessionOptions {
  /** Length of a continuous run (easy, long, recovery, steady cross) in minutes. */
  durationMin?: number;
  /** Interval level; defaults to the state's level. */
  level?: number;
  settings?: Pick<Settings, 'easySpeedKmh' | 'defaultInclinePct'>;
  /** Cross-training copies the interval reps by default; 'steady' is one continuous block. */
  crossStyle?: 'intervals' | 'steady';
}

const block = (label: BlockLabel, durationSec: number, speedKmh: number, inclinePct: number): Block => ({
  label,
  durationSec,
  speedKmh,
  inclinePct,
});

function intervalBlocks(level: number, speedKmh: number, incline: number): Block[] {
  const { reps, repSec, recoverySec } = ladderLevel(level);
  const strides = Array.from({ length: STRIDE_COUNT }, () => [
    block('stride', STRIDE_SEC, speedKmh, incline),
    block('walk', STRIDE_WALK_SEC, WALK_KMH, incline),
  ]).flat();
  const repBlocks = Array.from({ length: reps }, (_, i) =>
    i < reps - 1
      ? [block('rep', repSec, speedKmh, incline), block('recovery', recoverySec, REP_RECOVERY_KMH, incline)]
      : [block('rep', repSec, speedKmh, incline)],
  ).flat();
  return [
    block('warmup', WARMUP_SEC, WARMUP_KMH, incline),
    ...strides,
    ...repBlocks,
    block('cooldown', COOLDOWN_SEC, COOLDOWN_KMH, incline),
  ];
}

/** Builds the treadmill blocks for one session. */
export function buildSession(type: SessionType, state: ProgressionState, options: BuildSessionOptions = {}): Block[] {
  const incline = options.settings?.defaultInclinePct ?? DEFAULT_INCLINE_PCT;
  const easySpeed = options.settings?.easySpeedKmh ?? DEFAULT_EASY_SPEED_KMH;
  const level = options.level ?? state.intervalLevel;
  const steady = (minutes: number, speed: number, inclinePct = incline): Block[] => [
    block('steady', Math.round(minutes * 60), speed, inclinePct),
  ];

  switch (type) {
    case 'intervals':
      return intervalBlocks(level, state.intervalSpeedKmh, incline);
    case 'easy':
      return steady(options.durationMin ?? state.easyRunMin, easySpeed);
    case 'long':
      return steady(options.durationMin ?? state.longRunMin, easySpeed);
    case 'recovery':
      return steady(options.durationMin ?? RECOVERY_RUN_MIN, RECOVERY_RUN_KMH);
    case 'cross':
      return options.crossStyle === 'steady'
        ? steady(options.durationMin ?? state.easyRunMin, 0, 0)
        : intervalBlocks(level, 0, 0).map((b) => ({ ...b, speedKmh: 0, inclinePct: 0 }));
    case 'rest':
      return [];
  }
}

export function blocksMinutes(blocks: readonly Block[]): number {
  return blocks.reduce((sum, b) => sum + b.durationSec, 0) / 60;
}

export function isRunning(type: SessionType): boolean {
  return (RUNNING_TYPES as readonly SessionType[]).includes(type);
}

/** Running minutes of the sessions still in the plan (planned or finished; not skipped or moved). */
export function runningMinutes(sessions: readonly PlannedSession[]): number {
  return sessions
    .filter((s) => isRunning(s.type) && s.status !== 'skipped' && s.status !== 'moved')
    .reduce((sum, s) => sum + blocksMinutes(s.blocks), 0);
}
