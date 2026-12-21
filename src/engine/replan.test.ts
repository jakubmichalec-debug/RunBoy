import { addDays } from './dates';
import { planWeek } from './plan';
import { replanRestOfWeek } from './replan';
import { checkHardRules } from './rules';
import { SEED_SETTINGS, SEED_STATE } from './seed';
import { blocksMinutes } from './sessions';
import { deepFreeze, MON, settingsWith } from './testing';
import type { PlannedSession, Settings, WeekPlan } from './types';

const WED = addDays(MON, 2);
const summary = (sessions: readonly PlannedSession[]) => sessions.map((s) => [s.date, s.type, s.status]);
const withStatus = (week: WeekPlan, date: string, status: PlannedSession['status']): WeekPlan => ({
  ...week,
  sessions: week.sessions.map((s) => (s.date === date ? { ...s, status } : s)),
});
const days = (intervals: number, long: number, easy: number[]): Settings['preferredDays'] => ({
  ...SEED_SETTINGS.preferredDays,
  intervals: [intervals],
  long: [long],
  easy,
});

describe('replanRestOfWeek', () => {
  const planned = planWeek(SEED_SETTINGS, SEED_STATE, [], MON);
  // Seed week: Mon intervals, Wed easy, Fri easy, Sun long. Monday's intervals are done.
  const week = deepFreeze(withStatus(planned.week, MON, 'done'));

  it('keeps what is done and lays out the rest on the new days', () => {
    const settings = settingsWith({ runsPerWeekFrom: undefined, preferredDays: days(0, 5, [3, 6, 1]) });
    const result = replanRestOfWeek(week, settings, planned.state, WED);

    expect(summary(result.week.sessions)).toEqual([
      [MON, 'intervals', 'done'],
      [addDays(MON, 3), 'easy', 'planned'],
      [addDays(MON, 5), 'long', 'planned'],
      [addDays(MON, 6), 'easy', 'planned'],
    ]);
    expect(checkHardRules(result.week.sessions)).toEqual([]);
    expect(result.week.notes.at(-1)).toBe('Re-planned from Wed 9 Dec with your new settings.');
    expect(result.state.baselineWeekMin).toBe(result.week.plannedMin);
  });

  it('never adds a second interval session after the week already had one', () => {
    const settings = settingsWith({ preferredDays: days(3, 6, [1, 4, 2]) });
    const result = replanRestOfWeek(week, settings, planned.state, WED);
    expect(result.week.sessions.filter((s) => s.type === 'intervals')).toHaveLength(1);
  });

  it('leaves out a long run that would sit within 48 h of the intervals already run, with a note', () => {
    const settings = settingsWith({ preferredDays: days(4, 1, [2, 3, 5]) });
    // Mon intervals done; Tuesday is today and the new plan wants intervals Fri and the long run Tue.
    const tue = addDays(MON, 1);
    const result = replanRestOfWeek(week, settings, planned.state, tue);
    expect(result.week.sessions.some((s) => s.type === 'long')).toBe(false);
    expect(result.week.notes).toContain(
      'Long run not planned on Tue 8 Dec: Intervals (Mon 7 Dec) and the long run (Tue 8 Dec) need 48 h between them.',
    );
  });

  it('adds easy runs when runs per week go up, counting runs already used', () => {
    const settings = settingsWith({ runsPerWeek: 5, runsPerWeekFrom: undefined });
    const result = replanRestOfWeek(week, settings, planned.state, WED);
    // 5 runs: intervals (done) + long + 3 easy; Tuesday is past, so only Wed and Fri are left for easy runs.
    expect(summary(result.week.sessions).filter(([, type]) => type === 'easy')).toEqual([
      [WED, 'easy', 'planned'],
      [addDays(MON, 4), 'easy', 'planned'],
    ]);
  });

  it('drops easy runs when runs per week go down, and a skipped run still counts as used', () => {
    const skippedWed = withStatus(week, WED, 'skipped');
    const result = replanRestOfWeek(skippedWed, settingsWith({ runsPerWeek: 3, runsPerWeekFrom: undefined }), planned.state, WED);
    expect(summary(result.week.sessions)).toEqual([
      [MON, 'intervals', 'done'],
      [WED, 'easy', 'skipped'],
      [addDays(MON, 6), 'long', 'planned'],
    ]);
  });

  it('applies a new easy speed to the runs still ahead', () => {
    const result = replanRestOfWeek(week, settingsWith({ easySpeedKmh: 7.4 }), planned.state, WED);
    const easy = result.week.sessions.find((s) => s.type === 'easy' && s.status === 'planned');
    expect(easy?.blocks.every((b) => b.speedKmh === 7.4)).toBe(true);
  });

  it('caps the long run at 45 min when the injury flag goes on', () => {
    const state = { ...planned.state, longRunMin: 60 };
    const result = replanRestOfWeek({ ...week, capMin: undefined }, settingsWith({ injuryFlag: true }), state, WED);
    const long = result.week.sessions.find((s) => s.type === 'long');
    expect(blocksMinutes(long?.blocks ?? [])).toBe(45);
  });

  it("stays within the week's cap, counting what is already done", () => {
    const capped: WeekPlan = { ...week, capMin: 110 };
    const result = replanRestOfWeek(capped, settingsWith({ runsPerWeek: 5, runsPerWeekFrom: undefined }), planned.state, WED);
    expect(result.week.plannedMin).toBeLessThanOrEqual(110);
  });

  it('keeps the deload in a deload week and leaves the 10% reference alone', () => {
    const deload: WeekPlan = { ...week, deload: true };
    const result = replanRestOfWeek(deload, SEED_SETTINGS, planned.state, WED);
    expect(result.state).toBe(planned.state);
    expect(result.week.sessions.find((s) => s.type === 'long')?.reason).toBe('Deload week: 25% less running time.');
  });

  it('gives a new session a fresh id when a skipped one already has that day', () => {
    const skippedFri = withStatus(week, addDays(MON, 4), 'skipped');
    const settings = settingsWith({ runsPerWeek: 5, runsPerWeekFrom: undefined });
    const result = replanRestOfWeek(skippedFri, settings, planned.state, WED);
    const ids = result.week.sessions.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('changes nothing in a week that is over, and refuses invalid settings', () => {
    expect(replanRestOfWeek(week, SEED_SETTINGS, planned.state, addDays(MON, 7)).week).toBe(week);
    expect(() => replanRestOfWeek(week, settingsWith({ preferredDays: days(0, 1, [3]) }), planned.state, WED)).toThrow(
      /48 h/,
    );
  });

  it('re-plans the whole week when it has not started yet', () => {
    const result = replanRestOfWeek(planned.week, settingsWith({ preferredDays: days(1, 5, [3, 6, 0]) }), planned.state, addDays(MON, -1));
    expect(summary(result.week.sessions).map(([date, type]) => [date, type])).toEqual([
      [addDays(MON, 1), 'intervals'],
      [addDays(MON, 3), 'easy'],
      [addDays(MON, 5), 'long'],
      [addDays(MON, 6), 'easy'],
    ]);
  });
});

describe('replanRestOfWeek with moved sessions and old problems', () => {
  const planned = planWeek(SEED_SETTINGS, SEED_STATE, [], MON);

  it('keeps a session the user moved on the day it was moved to', () => {
    const moved: WeekPlan = {
      ...planned.week,
      sessions: planned.week.sessions.map((s) =>
        s.type === 'intervals' ? { ...s, date: addDays(MON, 3), movedFrom: MON, reason: 'Moved from Mon 7 Dec.' } : s,
      ),
    };
    const result = replanRestOfWeek(moved, SEED_SETTINGS, planned.state, addDays(MON, 1));
    const intervals = result.week.sessions.filter((s) => s.type === 'intervals');
    expect(intervals.map((s) => [s.date, s.status])).toEqual([[addDays(MON, 3), 'planned']]);
    expect(checkHardRules(result.week.sessions)).toEqual([]);
  });

  it('judges new sessions only by the rules they would break themselves', () => {
    // An old missed long run on Tue already sits 24 h from Monday's intervals.
    const broken: WeekPlan = {
      ...planned.week,
      sessions: planned.week.sessions.map((s) => (s.type === 'long' ? { ...s, date: addDays(MON, 1) } : s)),
    };
    const result = replanRestOfWeek(broken, settingsWith({ preferredDays: days(0, 6, [2, 4, 1]) }), planned.state, WED);
    expect(result.week.sessions.filter((s) => s.type === 'easy' && s.status === 'planned')).toHaveLength(2);
  });

  it('does not repeat its notes when settings are saved twice', () => {
    const capped: WeekPlan = { ...planned.week, capMin: 110 };
    const settings = settingsWith({ runsPerWeek: 5, runsPerWeekFrom: undefined });
    const once = replanRestOfWeek(capped, settings, planned.state, MON);
    const twice = replanRestOfWeek(once.week, settings, planned.state, MON);
    expect(twice.week.notes).toEqual(once.week.notes);
  });
});
