/** Pure view helpers for the screens: what to show today, block rows, totals and move options. */
import {
  addDays,
  canMove,
  isValidDate,
  runningMinutes,
  toLocalDate,
  type Block,
  type BlockLabel,
  type Log,
  type MoveCheck,
  type PlannedSession,
  type SessionType,
} from '../engine';

const SESSION_NAMES: Record<SessionType, string> = {
  intervals: 'Intervals',
  easy: 'Easy run',
  long: 'Long run',
  recovery: 'Recovery run',
  cross: 'Cross-training',
  rest: 'Rest',
};

const BLOCK_NAMES: Record<BlockLabel, string> = {
  warmup: 'Warm-up',
  stride: 'Strides',
  rep: 'Reps',
  recovery: 'Jog',
  steady: 'Steady',
  cooldown: 'Cool-down',
  walk: 'Walk',
};

export const sessionName = (type: SessionType): string => SESSION_NAMES[type];
export const blockName = (label: BlockLabel): string => BLOCK_NAMES[label];

const DAYS_IN_WEEK = 7;

/** "1:30", "10:00", "1:05:00". */
export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "11" or "6.5". */
export const formatSpeed = (kmh: number): string => (Number.isInteger(kmh) ? String(kmh) : kmh.toFixed(1));

export const totalSec = (blocks: readonly Block[]): number => blocks.reduce((sum, b) => sum + b.durationSec, 0);

/** Today's date, or the `?today=YYYY-MM-DD` override (for trying future days). */
export function currentDate(search: string, now: Date = new Date()): string {
  const override = new URLSearchParams(search).get('today');
  return override && isValidDate(override) ? override : toLocalDate(now);
}

// ---- Today -------------------------------------------------------------------------------------

export interface TodayView {
  /** Today's session (planned or already checked in), if today is not a rest day. */
  session?: PlannedSession;
  /** The next planned session after today. */
  next?: PlannedSession;
  /** Earlier sessions this week that were neither checked in nor skipped. */
  missed: PlannedSession[];
}

const isTraining = (s: PlannedSession): boolean => s.type !== 'rest';

export function todayView(sessions: readonly PlannedSession[], today: string): TodayView {
  const session = sessions.find(
    (s) => isTraining(s) && s.date === today && s.status !== 'moved' && s.status !== 'skipped',
  );
  const next = sessions.find((s) => isTraining(s) && s.date > today && s.status === 'planned');
  const missed = sessions.filter((s) => isTraining(s) && s.date < today && s.status === 'planned');
  return { ...(session ? { session } : {}), ...(next ? { next } : {}), missed };
}

/** "Today", "Tomorrow" or the short day name. */
export function relativeDay(date: string, today: string, formatDay: (d: string) => string): string {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return formatDay(date);
}

// ---- Blocks ------------------------------------------------------------------------------------

export type BlockRow =
  | { kind: 'single'; block: Block }
  | { kind: 'repeat'; count: number; work: Block; rest?: Block };

const REST_AFTER: Partial<Record<BlockLabel, BlockLabel>> = { stride: 'walk', rep: 'recovery' };

const sameBlock = (a: Block, b: Block): boolean =>
  a.label === b.label && a.durationSec === b.durationSec && a.speedKmh === b.speedKmh && a.inclinePct === b.inclinePct;

/** Folds strides and reps with their walks or jogs into one row each, so a session fits on one screen. */
export function groupBlocks(blocks: readonly Block[]): BlockRow[] {
  const rows: BlockRow[] = [];
  let i = 0;
  while (i < blocks.length) {
    const work = blocks[i] as Block;
    const restLabel = REST_AFTER[work.label];
    if (!restLabel) {
      rows.push({ kind: 'single', block: work });
      i += 1;
      continue;
    }
    let count = 0;
    let rest: Block | undefined;
    while (i < blocks.length && sameBlock(blocks[i] as Block, work)) {
      count += 1;
      i += 1;
      const after = blocks[i];
      if (after && after.label === restLabel) {
        rest ??= after;
        i += 1;
      }
    }
    rows.push({ kind: 'repeat', count, work, ...(rest ? { rest } : {}) });
  }
  return rows;
}

/** Number of reps in an interval (or interval-style cross) session. */
export const repCount = (blocks: readonly Block[]): number => blocks.filter((b) => b.label === 'rep').length;

// ---- Week --------------------------------------------------------------------------------------

export interface WeekTotals {
  plannedMin: number;
  doneMin: number;
}

/** Planned running minutes (skipped and moved excluded) and running minutes logged this week. */
export function weekTotals(sessions: readonly PlannedSession[], logs: readonly Log[], weekStart: string): WeekTotals {
  const weekEnd = addDays(weekStart, DAYS_IN_WEEK - 1);
  const doneSec = logs
    .filter((l) => l.date >= weekStart && l.date <= weekEnd)
    .filter((l) => l.status !== 'skipped' && l.type !== 'cross' && l.type !== 'rest')
    .reduce((sum, l) => sum + l.completedSec, 0);
  return { plannedMin: Math.round(runningMinutes(sessions)), doneMin: Math.round(doneSec / 60) };
}

export const weekDates = (weekStart: string): string[] =>
  Array.from({ length: DAYS_IN_WEEK }, (_, i) => addDays(weekStart, i));

export interface MoveOption {
  date: string;
  check: MoveCheck;
}

/** Every day of the week with whether the session can move there, and why not. */
export function moveOptions(stored: readonly PlannedSession[], sessionId: string, weekStart: string, today: string): MoveOption[] {
  return weekDates(weekStart).map((date) => ({ date, check: canMove(stored, sessionId, date, today) }));
}
