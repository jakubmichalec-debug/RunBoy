import { adjustWeek } from './adjust';
import { planWeek } from './plan';
import { SEED_STATE } from './seed';
import { blocksMinutes } from './sessions';
import { makeLog, MON, settingsWith, stateWith } from './testing';
import type { PlannedSession, WeekPlan } from './types';

const settings = settingsWith({ runsPerWeek: 5 });
const baseWeek = (): WeekPlan => planWeek(settings, SEED_STATE, [], MON).week;
const at = (sessions: PlannedSession[], date: string): PlannedSession => {
  const found = sessions.find((s) => s.date === date && s.status !== 'moved');
  if (!found) throw new Error(`no session on ${date}`);
  return found;
};
const withStatus = (week: WeekPlan, dates: string[], status: PlannedSession['status']): WeekPlan => ({
  ...week,
  sessions: week.sessions.map((s) => (dates.includes(s.date) ? { ...s, status } : s)),
});

describe('adjustWeek', () => {
  it('returns the plan unchanged when nothing applies', () => {
    const week = baseWeek();
    expect(adjustWeek(week, settings, SEED_STATE, [], MON)).toEqual(week.sessions);
  });

  it('swaps every upcoming run for cross-training after sharp pain', () => {
    const week = baseWeek();
    const sessions = adjustWeek(week, settings, stateWith({ crossTrainingSince: '2026-12-06' }), [], MON);

    expect(sessions.every((s) => s.type === 'cross')).toBe(true);
    const mon = at(sessions, MON);
    expect(mon.replaces).toBe('intervals');
    expect(mon.blocks.filter((b) => b.label === 'rep')).toHaveLength(5);
    expect(mon.reason).toMatch(/Cross-training.*sharp pain/);
    const sun = at(sessions, '2026-12-13');
    expect(sun.replaces).toBe('long');
    expect(blocksMinutes(sun.blocks)).toBe(45);
  });

  it('leaves finished and past sessions alone', () => {
    const week = withStatus(baseWeek(), [MON], 'done');
    const sessions = adjustWeek(week, settings, stateWith({ crossTrainingSince: MON }), [], '2026-12-08');

    expect(at(sessions, MON).type).toBe('intervals');
    expect(at(sessions, '2026-12-08').type).toBe('cross');
  });

  it('makes the next run easy after mild pain', () => {
    const week = withStatus(baseWeek(), [MON, '2026-12-08', '2026-12-09', '2026-12-11'], 'done');
    const sessions = adjustWeek(week, settings, stateWith({ easyOnlyAfter: '2026-12-11' }), [], '2026-12-12');

    const sun = at(sessions, '2026-12-13');
    expect(sun.type).toBe('easy');
    expect(sun.replaces).toBe('long');
    expect(blocksMinutes(sun.blocks)).toBe(30);
    expect(sun.reason).toMatch(/mild pain/);
  });

  it('turns Monday intervals into an easy run after mild pain the day before', () => {
    const sessions = adjustWeek(baseWeek(), settings, stateWith({ easyOnlyAfter: '2026-12-06' }), [], MON);
    expect(at(sessions, MON).type).toBe('easy');
    expect(at(sessions, '2026-12-13').type).toBe('long');
  });

  it('makes the next session a 30 min easy run after 5–13 days without running', () => {
    const logs = [makeLog({ date: '2026-11-30', type: 'easy' })];
    const sessions = adjustWeek(baseWeek(), settings, SEED_STATE, logs, MON);

    const mon = at(sessions, MON);
    expect(mon.type).toBe('easy');
    expect(blocksMinutes(mon.blocks)).toBe(30);
    expect(mon.reason).toMatch(/6 days without running/);
    expect(at(sessions, '2026-12-08').type).toBe('easy');
    expect(blocksMinutes(at(sessions, '2026-12-08').blocks)).toBe(25);
  });

  it('changes nothing after only 4 days without running', () => {
    const week = baseWeek();
    const logs = [makeLog({ date: '2026-12-02', type: 'easy' })];
    expect(adjustWeek(week, settings, SEED_STATE, logs, MON)).toEqual(week.sessions);
  });

  it('drops one upcoming easy run and shortens the rest by 20% after two mild pains mid-week', () => {
    const week = withStatus(baseWeek(), [MON, '2026-12-08'], 'done');
    const sessions = adjustWeek(week, settings, stateWith({ reducedLoadSince: '2026-12-08' }), [], '2026-12-09');

    const fri = at(sessions, '2026-12-11');
    expect(fri.status).toBe('skipped');
    expect(fri.reason).toMatch(/two mild-pain/);
    expect(blocksMinutes(at(sessions, '2026-12-09').blocks)).toBe(24);
    expect(blocksMinutes(at(sessions, '2026-12-13').blocks)).toBe(36);
  });

  it('never makes the restart run longer than what was planned', () => {
    const week = withStatus(planWeek(settings, stateWith({ easyRunMin: 20 }), [], MON).week, [MON], 'done');
    const logs = [makeLog({ date: '2026-11-30', type: 'easy' })];
    const tue = at(adjustWeek(week, settings, SEED_STATE, logs, '2026-12-08'), '2026-12-08');

    expect(blocksMinutes(tue.blocks)).toBe(20);
    expect(tue.reason).toMatch(/Easy 20 min to restart/);
  });

  it('applies the 20% cut to the easy run that replaces the next run after a second mild pain', () => {
    const week = withStatus(baseWeek(), [MON, '2026-12-08', '2026-12-09'], 'done');
    const state = stateWith({ easyOnlyAfter: '2026-12-10', reducedLoadSince: '2026-12-10' });
    const sessions = adjustWeek(week, settings, state, [], '2026-12-11');

    expect(at(sessions, '2026-12-11').status).toBe('skipped');
    const sun = at(sessions, '2026-12-13');
    expect(sun.type).toBe('easy');
    expect(blocksMinutes(sun.blocks)).toBe(24);
  });

  it('does not reduce a week that was already planned with the reduction', () => {
    const week = { ...baseWeek(), reducedLoad: true };
    expect(adjustWeek(week, settings, stateWith({ reducedLoadSince: '2026-12-01' }), [], MON)).toEqual(week.sessions);
  });

  it('updates an upcoming interval session after a late check-in changed the level', () => {
    const state = stateWith({ intervalLevel: 3, intervalReason: 'Up to L3 (4 × 2:00) because last intervals felt 8/10.' });
    const mon = at(adjustWeek(baseWeek(), settings, state, [], MON), MON);

    expect(mon.intervalLevel).toBe(3);
    expect(mon.blocks.filter((b) => b.label === 'rep')).toHaveLength(4);
    expect(mon.reason).toMatch(/L3/);
  });
});
