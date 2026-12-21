import { planWeek, SEED_SETTINGS, SEED_STATE, type Log, type WeekPlan } from '../engine';
import { aerobicSeries, intervalSeries, pastLogs, weeklyMinutes, WEEKS_SHOWN } from './history';

const MON = '2026-12-07';
const { week } = planWeek(SEED_SETTINGS, SEED_STATE, [], MON);
const sessionOn = (type: string) => {
  const s = week.sessions.find((x) => x.type === type);
  if (!s) throw new Error(type);
  return s;
};
const log = (over: Partial<Log> & Pick<Log, 'date' | 'type' | 'sessionId'>): Log => ({
  id: `log-${over.date}-${over.type}`,
  status: 'done',
  completedSec: 1800,
  pain: 'none',
  ...over,
});

describe('history series', () => {
  const intervals = sessionOn('intervals');
  const easy = sessionOn('easy');

  it('takes interval speed and level from the session that was run', () => {
    const logs = [log({ date: MON, type: 'intervals', sessionId: intervals.id, effort: 8, intervalLevel: 2 })];
    expect(intervalSeries(logs, [week])).toEqual([{ date: MON, speedKmh: 11, level: 2, effort: 8, isPartial: false }]);
  });

  it('falls back to the logged speed, and skips points it cannot place', () => {
    const logs = [
      log({ date: MON, type: 'intervals', sessionId: 'gone', intervalLevel: 3, speedKmh: 11.5, status: 'partial' }),
      log({ date: '2026-12-08', type: 'intervals', sessionId: 'gone', intervalLevel: 3 }),
      log({ date: '2026-12-09', type: 'intervals', sessionId: 'gone', status: 'skipped', speedKmh: 12, intervalLevel: 3 }),
    ];
    expect(intervalSeries(logs, [week])).toEqual([{ date: MON, speedKmh: 11.5, level: 3, isPartial: true }]);
  });

  it('pairs easy speed with average HR, oldest first', () => {
    const logs = [
      log({ date: '2026-12-11', type: 'easy', sessionId: 'x', avgHr: 140, speedKmh: 7.2 }),
      log({ date: easy.date, type: 'easy', sessionId: easy.id, avgHr: 145 }),
      log({ date: '2026-12-12', type: 'easy', sessionId: easy.id }),
      log({ date: '2026-12-13', type: 'long', sessionId: 'unknown', avgHr: 150 }),
    ];
    expect(aerobicSeries(logs, [week])).toEqual([
      { date: easy.date, speedKmh: 7, avgHr: 145, type: 'easy' },
      { date: '2026-12-11', speedKmh: 7.2, avgHr: 140, type: 'easy' },
    ]);
  });

  it('adds up run minutes per week, leaving out skips and cross-training', () => {
    const logs = [
      log({ date: MON, type: 'intervals', sessionId: intervals.id, completedSec: 1950 }),
      log({ date: '2026-12-09', type: 'easy', sessionId: easy.id, completedSec: 1800 }),
      log({ date: '2026-12-10', type: 'cross', sessionId: 'c', completedSec: 1800 }),
      log({ date: '2026-12-11', type: 'easy', sessionId: 'e', status: 'skipped', completedSec: 0 }),
    ];
    expect(weeklyMinutes(logs, [week])).toEqual([{ weekStart: MON, plannedMin: 138, doneMin: 63 }]);
  });

  it(`shows the last ${WEEKS_SHOWN} weeks`, () => {
    const weeks: WeekPlan[] = Array.from({ length: 15 }, (_, i) => ({ ...week, weekStart: `2026-0${1 + Math.floor(i / 4)}-0${1 + (i % 4)}` }));
    const result = weeklyMinutes([], weeks);
    expect(result).toHaveLength(WEEKS_SHOWN);
    expect(result.at(-1)?.weekStart).toBe('2026-04-03');
  });

  it('lists past entries newest first and leaves out future ones', () => {
    const logs = [
      log({ date: MON, type: 'intervals', sessionId: 'a' }),
      log({ date: '2026-12-20', type: 'easy', sessionId: 'b' }),
      log({ date: '2026-12-09', type: 'easy', sessionId: 'c' }),
    ];
    expect(pastLogs(logs, '2026-12-10').map((l) => l.date)).toEqual(['2026-12-09', MON]);
  });
});
