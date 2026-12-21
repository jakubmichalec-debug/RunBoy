/** The interval ladder from SPEC.md. All levels run at the current interval speed. */

export interface LadderLevel {
  level: number;
  reps: number;
  repSec: number;
  recoverySec: number;
}

export const LADDER: readonly LadderLevel[] = [
  { level: 1, reps: 6, repSec: 60, recoverySec: 120 },
  { level: 2, reps: 5, repSec: 90, recoverySec: 90 },
  { level: 3, reps: 4, repSec: 120, recoverySec: 120 },
  { level: 4, reps: 5, repSec: 120, recoverySec: 120 },
  { level: 5, reps: 4, repSec: 180, recoverySec: 150 },
  { level: 6, reps: 5, repSec: 180, recoverySec: 150 },
  { level: 7, reps: 4, repSec: 240, recoverySec: 180 },
];

export const MIN_LEVEL = 1;
export const MAX_LEVEL = LADDER.length;

export function ladderLevel(level: number): LadderLevel {
  const found = LADDER.find((l) => l.level === level);
  if (!found) throw new Error(`Interval level ${level} does not exist; use L${MIN_LEVEL}–L${MAX_LEVEL}`);
  return found;
}

export function clampLevel(level: number): number {
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level));
}

const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** "L3 (4 × 2:00)" */
export function describeLevel(level: number): string {
  const l = ladderLevel(level);
  return `L${l.level} (${l.reps} × ${clock(l.repSec)})`;
}
