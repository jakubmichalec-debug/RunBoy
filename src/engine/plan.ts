/**
 * planWeek: builds one Mon–Sun week from settings, progression state and logs.
 * Week-level decisions live here (template, volume growth, deload, the +10% cap,
 * time off). Day-to-day changes from pain and gaps are applied by adjustWeek.
 */
import {
  DAY_AFTER_INTERVALS_CUT_MIN,
  DELOAD_EVERY_WEEKS,
  DELOAD_FACTOR,
  DELOAD_FLOOR_MIN,
  EASY_MAX_MIN,
  EASY_MIN_MIN,
  INJURY_LONG_CAP_MIN,
  LONG_FLOOR_MIN,
  LONG_GAP_DAYS,
  LONG_MAX_MIN,
  LONG_RUN_EASY_EFFORT,
  LONG_RUNS_BEFORE_EASY_GROWS,
  MIN_RUNS_PER_WEEK,
  REDUCED_LOAD_FACTOR,
  VOLUME_STEP_MIN,
  WEEKLY_INCREASE,
} from './constants';
import { addDays, daysBetween, formatDay, startOfWeek } from './dates';
import { clampLevel, describeLevel } from './ladder';
import { validateSettings } from './rules';
import { blocksMinutes, buildSession, isRunning, runningMinutes } from './sessions';
import type {
  Log,
  PlannedSession,
  PlanWeekResult,
  ProgressionState,
  RunningType,
  RunsPerWeek,
  Settings,
} from './types';

const DEFAULT_INTERVALS_DAY = 0;
const DEFAULT_LONG_DAY = 6;
const FIXED_PRIORITY = -1;
const DAYS_IN_WEEK = 7;

/** A session before its blocks are built. */
export interface Draft {
  date: string;
  type: RunningType;
  /** Easy runs only: 0 = kept longest. */
  priority: number;
  minutes: number;
  level?: number;
  reason?: string;
}

interface Growth {
  state: ProgressionState;
  longReason?: string;
  easyReason?: string;
}

export interface Cap {
  min: number;
  why: string;
}

const sum = (drafts: readonly Draft[]): number => drafts.reduce((total, d) => total + d.minutes, 0);
const byDate = <T extends { date: string }>(a: T, b: T): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

export function effectiveRunsPerWeek(settings: Settings, weekStart: string): RunsPerWeek {
  const change = settings.runsPerWeekFrom;
  return change && weekStart >= change.date ? change.runsPerWeek : settings.runsPerWeek;
}

export function isVolumeFrozen(state: ProgressionState, date: string): boolean {
  return state.volumeFrozenUntil !== undefined && date < state.volumeFrozenUntil;
}

/** Date of the last finished run (done or partial) before `date`. */
export function lastRunBefore(logs: readonly Log[], date: string): string | undefined {
  return logs
    .filter((l) => isRunning(l.type) && (l.status === 'done' || l.status === 'partial') && l.date < date)
    .map((l) => l.date)
    .sort()
    .at(-1);
}

/** Full days without running before `date`; undefined when there are no runs logged yet. */
export function daysWithoutRunning(logs: readonly Log[], date: string): number | undefined {
  const last = lastRunBefore(logs, date);
  return last === undefined ? undefined : daysBetween(last, date) - 1;
}

const intervalMinutes = (state: ProgressionState, level: number): number =>
  blocksMinutes(buildSession('intervals', state, { level }));

/** Long run +5 min after an easy-feeling long run last week; easy runs +5 after two long-run increases. */
function planVolumeGrowth(
  settings: Settings,
  state: ProgressionState,
  logs: readonly Log[],
  weekStart: string,
  allowed: boolean,
): Growth {
  const noGrowth: Growth = { state: { ...state, longRunGrowthStreak: 0 } };
  if (!allowed || settings.injuryFlag) return noGrowth;

  const lastWeekStart = addDays(weekStart, -DAYS_IN_WEEK);
  const lastLong = logs
    .filter((l) => l.type === 'long' && l.status === 'done' && l.date < weekStart && l.date >= lastWeekStart)
    .sort(byDate)
    .at(-1);
  const feltEasy =
    lastLong !== undefined && lastLong.pain === 'none' && lastLong.effort !== undefined && lastLong.effort <= LONG_RUN_EASY_EFFORT;
  if (!feltEasy || state.longRunMin >= LONG_MAX_MIN) return noGrowth;

  const longRunMin = Math.min(LONG_MAX_MIN, state.longRunMin + VOLUME_STEP_MIN);
  const streak = state.longRunGrowthStreak + 1;
  const longReason = `Long run up to ${longRunMin} min because the last one felt ${lastLong.effort}/10.`;
  if (streak < LONG_RUNS_BEFORE_EASY_GROWS || state.easyRunMin >= EASY_MAX_MIN) {
    return { state: { ...state, longRunMin, longRunGrowthStreak: streak }, longReason };
  }
  const easyRunMin = Math.min(EASY_MAX_MIN, state.easyRunMin + VOLUME_STEP_MIN);
  return {
    state: { ...state, longRunMin, easyRunMin, longRunGrowthStreak: 0 },
    longReason,
    easyReason: `Easy runs up to ${easyRunMin} min after two long-run increases in a row.`,
  };
}

export interface DraftReasons {
  intervals?: string;
  long?: string;
  easy?: string;
}

/** The weekly template: intervals, long run, and easy runs on the preferred days by priority. */
export function draftWeek(
  settings: Settings,
  state: ProgressionState,
  weekStart: string,
  runs: number,
  intervalLevel: number,
  reasons: DraftReasons,
): Draft[] {
  const intervalsDay = settings.preferredDays.intervals[0] ?? DEFAULT_INTERVALS_DAY;
  const longDay = settings.preferredDays.long[0] ?? DEFAULT_LONG_DAY;
  const easyDays = settings.preferredDays.easy
    .filter((d) => d !== intervalsDay && d !== longDay)
    .slice(0, Math.max(0, runs - 2));
  const longMin = settings.injuryFlag ? Math.min(state.longRunMin, INJURY_LONG_CAP_MIN) : state.longRunMin;

  const drafts: Draft[] = [
    {
      date: addDays(weekStart, intervalsDay),
      type: 'intervals',
      priority: FIXED_PRIORITY,
      minutes: intervalMinutes(state, intervalLevel),
      level: intervalLevel,
      reason: reasons.intervals,
    },
    { date: addDays(weekStart, longDay), type: 'long', priority: FIXED_PRIORITY, minutes: longMin, reason: reasons.long },
    ...easyDays.map((day, priority): Draft => {
      const afterIntervals = day === intervalsDay + 1;
      const minutes = afterIntervals
        ? Math.max(EASY_MIN_MIN, state.easyRunMin - DAY_AFTER_INTERVALS_CUT_MIN)
        : state.easyRunMin;
      return { date: addDays(weekStart, day), type: 'easy', priority, minutes, reason: reasons.easy };
    }),
  ];
  return drafts.sort(byDate);
}

/** Rule 4 and the pain/time-off cuts, measured against the last normal week. */
function weeklyCap(baselineMin: number | undefined, flags: { longGap: boolean; reducedLoad: boolean; frozen: boolean }): Cap | undefined {
  if (baselineMin === undefined) return undefined;
  if (flags.longGap) return { min: baselineMin * REDUCED_LOAD_FACTOR, why: 'for the 20% cut after time off' };
  if (flags.reducedLoad) {
    return { min: baselineMin * REDUCED_LOAD_FACTOR, why: 'for the 20% cut after two mild-pain check-ins' };
  }
  if (flags.frozen) return { min: baselineMin, why: 'while volume is frozen after pain' };
  return { min: baselineMin * (1 + WEEKLY_INCREASE), why: 'to keep this week within 10% of last week' };
}

/** Takes minutes off the longest easy runs (lowest priority first), never below 20 min. */
function shrinkToBudget(minutes: readonly number[], budget: number): number[] {
  let result = [...minutes];
  while (result.reduce((a, b) => a + b, 0) > budget) {
    const longest = Math.max(...result);
    if (longest <= EASY_MIN_MIN) break;
    const index = result.lastIndexOf(longest);
    result = result.map((m, i) => (i === index ? m - 1 : m));
  }
  return result;
}

/** Trims easy runs (then drops the lowest-priority ones, then the long run) until the week fits the cap. */
export function fitToCap(drafts: readonly Draft[], cap: Cap, notes: string[]): Draft[] {
  if (sum(drafts) <= cap.min) return [...drafts];

  const fixed = drafts.filter((d) => d.type !== 'easy');
  const easy = drafts.filter((d) => d.type === 'easy').sort((a, b) => a.priority - b.priority);
  const budget = cap.min - sum(fixed);
  let keep = easy.length;
  while (keep > 0 && keep * EASY_MIN_MIN > budget) keep--;
  easy.slice(keep).forEach((d) => notes.push(`Dropped ${formatDay(d.date)}'s easy run ${cap.why}.`));

  const kept = easy.slice(0, keep);
  const minutes = shrinkToBudget(
    kept.map((d) => d.minutes),
    budget,
  );
  const trimmed = kept.map((d, i): Draft => {
    const m = minutes[i] ?? d.minutes;
    return m === d.minutes ? d : { ...d, minutes: m, reason: `Shortened to ${m} min ${cap.why}.` };
  });

  const result = [...fixed, ...trimmed];
  const over = sum(result) - cap.min;
  if (over <= 0) return result.sort(byDate);
  notes.push(`Long run shortened ${cap.why}.`);
  return result
    .map((d): Draft => {
      if (d.type !== 'long') return d;
      const m = Math.max(LONG_FLOOR_MIN, Math.floor(d.minutes - over));
      return { ...d, minutes: m, reason: `Shortened to ${m} min ${cap.why}.` };
    })
    .sort(byDate);
}

/** Every 4th week: 25% less running time (intervals are already one level down). */
export function applyDeload(drafts: readonly Draft[]): Draft[] {
  const total = sum(drafts);
  const intervals = sum(drafts.filter((d) => d.type === 'intervals'));
  const scalable = total - intervals;
  if (scalable <= 0) return [...drafts];
  const factor = Math.max(0, (total * DELOAD_FACTOR - intervals) / scalable);
  return drafts.map((d) =>
    d.type === 'intervals'
      ? d
      : { ...d, minutes: Math.max(DELOAD_FLOOR_MIN, Math.floor(d.minutes * factor)), reason: 'Deload week: 25% less running time.' },
  );
}

export function toSession(draft: Draft, state: ProgressionState, settings: Settings): PlannedSession {
  const blocks =
    draft.type === 'intervals'
      ? buildSession('intervals', state, { level: draft.level, settings })
      : buildSession(draft.type, state, { durationMin: draft.minutes, settings });
  return {
    id: `${draft.date}-${draft.type}`,
    date: draft.date,
    type: draft.type,
    blocks,
    status: 'planned',
    ...(draft.type === 'intervals' ? { intervalLevel: draft.level } : {}),
    ...(draft.reason ? { reason: draft.reason } : {}),
  };
}

/**
 * Plans the week that contains `weekStart` (any date; the week runs Mon–Sun).
 * Returns the week and the progression state to store with it. Call once per
 * week and save both: calling it again with the returned state plans the next week.
 */
export function planWeek(
  settings: Settings,
  state: ProgressionState,
  logs: readonly Log[],
  weekStart: string,
): PlanWeekResult {
  const settingsErrors = validateSettings(settings);
  if (settingsErrors.length > 0) throw new Error(`Cannot plan with these settings: ${settingsErrors.join(' ')}`);

  const start = startOfWeek(weekStart);
  const weekIndex = state.weekIndex + 1;
  const deload = weekIndex % DELOAD_EVERY_WEEKS === 0;
  const reducedLoad = state.reducedLoadSince !== undefined;
  const frozen = isVolumeFrozen(state, start);
  const lastRun = lastRunBefore(logs, start);
  const gapDays = daysWithoutRunning(logs, start);
  const longGap = gapDays !== undefined && gapDays >= LONG_GAP_DAYS && state.timeOffHandledAfter !== lastRun;
  const notes: string[] = [];

  let next: ProgressionState = { ...state, weekIndex, intervalReason: undefined };
  let intervalReason = state.intervalReason;
  if (longGap) {
    const level = clampLevel(state.intervalLevel - 1);
    next = { ...next, intervalLevel: level, timeOffHandledAfter: lastRun };
    intervalReason = `Down to ${describeLevel(level)} after ${gapDays} days without running.`;
    notes.push(`${gapDays} days without running: intervals one level down and 20% less running time.`);
  }

  const canGrow = !deload && !frozen && !reducedLoad && next.crossTrainingSince === undefined && !longGap;
  const growth = planVolumeGrowth(settings, next, logs, start, canGrow);
  next = growth.state;

  const runs = Math.max(MIN_RUNS_PER_WEEK, effectiveRunsPerWeek(settings, start) - (reducedLoad ? 1 : 0));
  const level = deload ? clampLevel(next.intervalLevel - 1) : next.intervalLevel;
  const deloadReason =
    level !== next.intervalLevel ? `Deload week: one level below your current L${next.intervalLevel}.` : undefined;
  let drafts = draftWeek(settings, next, start, runs, level, {
    intervals: deloadReason ?? intervalReason,
    long: growth.longReason,
    easy: growth.easyReason,
  });

  const cap = weeklyCap(state.baselineWeekMin, { longGap, reducedLoad, frozen });
  if (cap) drafts = fitToCap(drafts, cap, notes);
  if (deload) {
    drafts = applyDeload(drafts);
    notes.push(`Deload week: 25% less running time${deloadReason ? ' and intervals one level down' : ''}.`);
  }

  const sessions = drafts.map((d) => toSession(d, next, settings));
  const plannedMin = runningMinutes(sessions);
  if (!deload) next = { ...next, baselineWeekMin: plannedMin };

  return {
    week: { weekStart: start, weekIndex, deload, reducedLoad, plannedMin, capMin: cap?.min, sessions, notes },
    state: next,
  };
}
