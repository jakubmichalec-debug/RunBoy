/** Data for the History screen: past check-ins and the three charts' series. */
import { startOfWeek, type Log, type PlannedSession, type SessionType, type WeekPlan } from '../engine';

const RUNNING: ReadonlySet<SessionType> = new Set(['intervals', 'easy', 'long', 'recovery']);
const AEROBIC: ReadonlySet<SessionType> = new Set(['easy', 'long', 'recovery']);
/** Weeks shown in the weekly-minutes chart. */
export const WEEKS_SHOWN = 12;

const byDate = <T extends { date: string }>(a: T, b: T): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const isRun = (l: Log): boolean => l.status === 'done' || l.status === 'partial';

function sessionsById(weeks: readonly WeekPlan[]): Map<string, PlannedSession> {
  return new Map(weeks.flatMap((w) => w.sessions).map((s) => [s.id, s]));
}

/** Past check-ins and skips, newest first. */
export function pastLogs(logs: readonly Log[], today: string): Log[] {
  return logs.filter((l) => l.date <= today).sort((a, b) => byDate(b, a));
}

export interface IntervalPoint {
  date: string;
  speedKmh: number;
  level: number;
  effort?: number;
  isPartial: boolean;
}

/** Rep speed and level of every interval session run (cross-training excluded). */
export function intervalSeries(logs: readonly Log[], weeks: readonly WeekPlan[]): IntervalPoint[] {
  const sessions = sessionsById(weeks);
  return logs
    .filter((l) => l.type === 'intervals' && isRun(l))
    .sort(byDate)
    .flatMap((l): IntervalPoint[] => {
      const session = sessions.get(l.sessionId);
      const reps = session?.blocks.filter((b) => b.label === 'rep') ?? [];
      const speedKmh = reps.length > 0 ? Math.max(...reps.map((b) => b.speedKmh)) : l.speedKmh;
      const level = l.intervalLevel ?? session?.intervalLevel;
      if (speedKmh === undefined || level === undefined) return [];
      return [{ date: l.date, speedKmh, level, isPartial: l.status === 'partial', ...(l.effort ? { effort: l.effort } : {}) }];
    });
}

export interface AerobicPoint {
  date: string;
  speedKmh: number;
  avgHr: number;
  type: SessionType;
}

/** Easy, long and recovery runs with an average HR: the speed you ran and the heart rate it cost. */
export function aerobicSeries(logs: readonly Log[], weeks: readonly WeekPlan[]): AerobicPoint[] {
  const sessions = sessionsById(weeks);
  return logs
    .filter((l) => AEROBIC.has(l.type) && isRun(l) && l.avgHr !== undefined)
    .sort(byDate)
    .flatMap((l): AerobicPoint[] => {
      const speedKmh = l.speedKmh ?? sessions.get(l.sessionId)?.blocks.find((b) => b.label === 'steady')?.speedKmh;
      return speedKmh === undefined || l.avgHr === undefined ? [] : [{ date: l.date, speedKmh, avgHr: l.avgHr, type: l.type }];
    });
}

export interface WeekMinutes {
  weekStart: string;
  plannedMin: number;
  doneMin: number;
}

/** Planned and run minutes for the last WEEKS_SHOWN stored weeks, oldest first. */
export function weeklyMinutes(logs: readonly Log[], weeks: readonly WeekPlan[]): WeekMinutes[] {
  const done = new Map<string, number>();
  logs
    .filter((l) => RUNNING.has(l.type) && isRun(l))
    .forEach((l) => {
      const week = startOfWeek(l.date);
      done.set(week, (done.get(week) ?? 0) + l.completedSec);
    });
  return [...weeks]
    .sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1))
    .slice(-WEEKS_SHOWN)
    .map((w) => ({
      weekStart: w.weekStart,
      plannedMin: Math.round(w.plannedMin),
      doneMin: Math.round((done.get(w.weekStart) ?? 0) / 60),
    }));
}
