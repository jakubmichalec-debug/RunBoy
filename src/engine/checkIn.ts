/** applyCheckIn: how a session's check-in changes the progression state (SPEC.md "Progression and adaptation"). */
import {
  EASY_HR_DROP_BPM,
  EASY_HR_RUNS,
  EASY_SPEED_STEP_KMH,
  FREEZE_DAYS,
  MAX_EFFORT,
  MILD_PAIN_WINDOW_DAYS,
  PHYSIO_NOTE,
  SAME_EFFORT,
  TENS_BEFORE_DROP,
  TOP_LEVEL_DROP_TO,
  TOP_LEVEL_SPEED_STEP_KMH,
  UP_EFFORT_MAX,
} from './constants';
import { addDays, daysBetween, formatDay } from './dates';
import { clampLevel, describeLevel, MAX_LEVEL } from './ladder';
import { isRunning } from './sessions';
import type { CheckInResult, Log, ProgressionState } from './types';

interface LadderOutcome {
  state: ProgressionState;
  change?: string;
}

/** The interval-ladder table. Only called for a done or partial interval check-in. */
function nextIntervalLevel(state: ProgressionState, log: Log): LadderOutcome {
  if (log.pain === 'sharp') return { state };

  if (log.effort === MAX_EFFORT) {
    const tens = state.consecutiveTens + 1;
    if (tens < TENS_BEFORE_DROP) return { state: { ...state, consecutiveTens: tens } };
    const level = clampLevel(state.intervalLevel - 1);
    const change = `Down to ${describeLevel(level)} after two 10/10 interval sessions in a row.`;
    return { state: { ...state, consecutiveTens: 0, intervalLevel: level, intervalReason: change }, change };
  }

  const reset = { ...state, consecutiveTens: 0 };
  // A deload session runs one level down; feeling fine there is no reason to skip a level.
  const ranEasierLevel = log.intervalLevel !== undefined && log.intervalLevel < state.intervalLevel;
  const holdsLevel =
    ranEasierLevel ||
    log.pain === 'mild' ||
    log.status === 'partial' ||
    log.effort === undefined ||
    log.effort >= SAME_EFFORT;
  if (holdsLevel || (log.effort ?? MAX_EFFORT) > UP_EFFORT_MAX) return { state: reset };
  // From here on: done, no pain, effort ≤ 8.

  if (state.intervalLevel >= MAX_LEVEL) {
    const speed = state.intervalSpeedKmh + TOP_LEVEL_SPEED_STEP_KMH;
    const change = `Speed up to ${speed} km/h and back to ${describeLevel(TOP_LEVEL_DROP_TO)} because L7 felt ${log.effort}/10.`;
    return {
      state: { ...reset, intervalSpeedKmh: speed, intervalLevel: TOP_LEVEL_DROP_TO, intervalReason: change },
      change,
    };
  }
  const level = state.intervalLevel + 1;
  const change = `Up to ${describeLevel(level)} because last intervals felt ${log.effort}/10.`;
  return { state: { ...reset, intervalLevel: level, intervalReason: change }, change };
}

const laterDate = (a: string | undefined, b: string): string => (a !== undefined && a > b ? a : b);

interface PainOutcome {
  state: ProgressionState;
  changes: string[];
  alerts: string[];
}

function applyPain(state: ProgressionState, log: Log, history: readonly Log[]): PainOutcome {
  const changes: string[] = [];
  let next = { ...state };

  if (log.pain === 'none') {
    if (next.crossTrainingSince !== undefined) {
      next = { ...next, crossTrainingSince: undefined };
      changes.push('Pain-free check-in: running is back on.');
    }
    if (next.reducedLoadSince !== undefined) {
      next = { ...next, reducedLoadSince: undefined };
      changes.push('Pain-free check-in: back to the full number of runs.');
    }
    return { state: next, changes, alerts: [] };
  }

  const frozenUntil = laterDate(next.volumeFrozenUntil, addDays(log.date, FREEZE_DAYS));
  next = { ...next, volumeFrozenUntil: frozenUntil };

  if (log.pain === 'sharp') {
    next = { ...next, crossTrainingSince: log.date };
    changes.push('Sharp pain: cross-training (bike or rower) instead of running until a pain-free check-in.');
    return { state: next, changes, alerts: [PHYSIO_NOTE] };
  }

  next = { ...next, easyOnlyAfter: log.date };
  changes.push(`Mild pain: the next run is easy, and no volume increase until ${formatDay(frozenUntil)}.`);

  const earlierMild = history.some((h) => {
    const gap = daysBetween(h.date, log.date);
    return h.id !== log.id && h.pain === 'mild' && h.status !== 'skipped' && gap >= 0 && gap <= MILD_PAIN_WINDOW_DAYS;
  });
  if (earlierMild) {
    next = { ...next, reducedLoadSince: log.date };
    changes.push('Second mild pain within 7 days: one run fewer per week and 20% less time until a pain-free check-in.');
  }
  return { state: next, changes, alerts: [] };
}

/** Suggests +0.5 km/h when easy-run HR at one speed fell 5+ bpm across the last 3 runs. */
function easySpeedSuggestion(log: Log, history: readonly Log[]): string[] {
  const usable = (l: Log): boolean =>
    (l.type === 'easy' || l.type === 'long') && l.status === 'done' && l.avgHr !== undefined && l.speedKmh !== undefined;
  if (!usable(log)) return [];

  const runs = [...history.filter((h) => h.id !== log.id && usable(h)), log]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(-EASY_HR_RUNS);
  if (runs.length < EASY_HR_RUNS || runs.some((r) => r.speedKmh !== log.speedKmh)) return [];

  const first = runs[0]?.avgHr ?? 0;
  const last = log.avgHr ?? 0;
  if (first - last < EASY_HR_DROP_BPM) return [];
  const speed = (log.speedKmh ?? 0) + EASY_SPEED_STEP_KMH;
  return [`Easy HR fell from ${first} to ${last} bpm at ${log.speedKmh} km/h over your last 3 runs: try ${speed} km/h.`];
}

/**
 * Applies one check-in to the progression state. `history` is every earlier log
 * (used for the two-mild-pains rule and the easy-speed suggestion). Pure: inputs are not changed.
 */
export function applyCheckIn(state: ProgressionState, log: Log, history: readonly Log[] = []): CheckInResult {
  if (log.status === 'skipped') return { state: { ...state }, changes: [], suggestions: [], alerts: [] };

  let next: ProgressionState = { ...state };
  const changes: string[] = [];

  if (next.easyOnlyAfter !== undefined && isRunning(log.type) && log.date > next.easyOnlyAfter) {
    next = { ...next, easyOnlyAfter: undefined };
  }

  if (log.type === 'intervals') {
    const ladder = nextIntervalLevel(next, log);
    next = ladder.state;
    if (ladder.change) changes.push(ladder.change);
  }

  const pain = applyPain(next, log, history);
  return {
    state: pain.state,
    changes: [...changes, ...pain.changes],
    suggestions: easySpeedSuggestion(log, history),
    alerts: pain.alerts,
  };
}
