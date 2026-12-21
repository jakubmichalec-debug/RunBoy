/** The scheduler's hard rules (SPEC.md "Hard rules") and Settings validation. */
import { MIN_DAYS_INTERVALS_TO_LONG } from './constants';
import { daysBetween, formatDay } from './dates';
import type { PlannedSession, RunsPerWeek, Settings } from './types';

const DAYS_PER_WEEK = 7;
const RUNS_FOR_ONE_REST_DAY = 5;
const MAX_HR_RANGE = [120, 230] as const;
const SPEED_RANGE = [3, 20] as const;
const INCLINE_RANGE = [0, 15] as const;
const VALID_RUNS: readonly RunsPerWeek[] = [3, 4, 5];

/** A session that still takes up its day: planned or already run. */
export function isActive(session: PlannedSession): boolean {
  return (session.status === 'planned' || session.status === 'done' || session.status === 'partial') && session.type !== 'rest';
}

/** Rule 3: one rest day a week, two in 3- and 4-run weeks. */
export function requiredRestDays(activeSessions: number): number {
  return activeSessions >= RUNS_FOR_ONE_REST_DAY ? 1 : 2;
}

/**
 * Checks one week's sessions against hard rules 1–3. Returns one message per
 * broken rule (empty when the week is fine). Rule 4 (+10%) is enforced by planWeek;
 * rule 5 (no stacking) by reschedule.
 */
export function checkHardRules(sessions: readonly PlannedSession[]): string[] {
  const active = sessions.filter(isActive);
  const intervals = active.filter((s) => s.type === 'intervals');
  const longRuns = active.filter((s) => s.type === 'long');
  const violations: string[] = [];

  if (intervals.length > 1) violations.push('Only one interval session per week.');

  for (const i of intervals) {
    for (const l of longRuns) {
      if (Math.abs(daysBetween(i.date, l.date)) < MIN_DAYS_INTERVALS_TO_LONG) {
        violations.push(
          `Intervals (${formatDay(i.date)}) and the long run (${formatDay(l.date)}) need 48 h between them.`,
        );
      }
    }
  }

  const dates = active.map((s) => s.date);
  const doubled = [...new Set(dates.filter((d, i) => dates.indexOf(d) !== i))];
  doubled.forEach((d) => violations.push(`Two sessions on ${formatDay(d)}.`));

  const restDays = DAYS_PER_WEEK - new Set(dates).size;
  const required = requiredRestDays(active.length);
  if (restDays < required) {
    violations.push(`This week needs at least ${required} rest day${required > 1 ? 's' : ''}.`);
  }
  return violations;
}

const inRange = (value: number, [min, max]: readonly [number, number]): boolean =>
  Number.isFinite(value) && value >= min && value <= max;

const isWeekday = (d: number): boolean => Number.isInteger(d) && d >= 0 && d <= 6;

/** Problems with the Settings that would stop the planner from keeping the hard rules. */
export function validateSettings(settings: Settings): string[] {
  const errors: string[] = [];
  const { intervals, long, easy } = settings.preferredDays;
  const maxRuns = Math.max(settings.runsPerWeek, settings.runsPerWeekFrom?.runsPerWeek ?? 0);

  if (!VALID_RUNS.includes(settings.runsPerWeek)) errors.push('Runs per week must be 3, 4 or 5.');
  if (intervals.length !== 1 || !isWeekday(intervals[0] ?? -1)) errors.push('Pick one day for intervals.');
  if (long.length !== 1 || !isWeekday(long[0] ?? -1)) errors.push('Pick one day for the long run.');

  const intervalsDay = intervals[0];
  const longDay = long[0];
  if (intervalsDay !== undefined && longDay !== undefined) {
    if (Math.abs(intervalsDay - longDay) < MIN_DAYS_INTERVALS_TO_LONG) {
      errors.push('Intervals and the long run need 48 h between them.');
    }
  }
  if (!easy.every(isWeekday) || new Set(easy).size !== easy.length) errors.push('Easy days must be different weekdays.');
  if (easy.some((d) => d === intervalsDay || d === longDay)) {
    errors.push('Easy days cannot be the intervals or long-run day.');
  }
  const easyNeeded = maxRuns - 2;
  if (easy.length < easyNeeded) errors.push(`${maxRuns} runs a week need ${easyNeeded} easy days.`);

  if (!inRange(settings.maxHr, MAX_HR_RANGE)) errors.push('Max HR must be between 120 and 230.');
  if (!inRange(settings.easySpeedKmh, SPEED_RANGE)) errors.push('Easy speed must be between 3 and 20 km/h.');
  if (!inRange(settings.defaultInclinePct, INCLINE_RANGE)) errors.push('Incline must be between 0 and 15%.');
  return errors;
}
