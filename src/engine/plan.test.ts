import { applyCheckIn } from './checkIn';
import { addDays } from './dates';
import { planWeek } from './plan';
import { checkHardRules } from './rules';
import { SEED_SETTINGS, SEED_STATE } from './seed';
import { blocksMinutes } from './sessions';
import { byType, makeLog, MON, settingsWith, stateWith } from './testing';
import type { Log, PlannedSession, Settings } from './types';

const minutesOf = (session: PlannedSession | undefined): number => blocksMinutes(session?.blocks ?? []);
const only = (sessions: PlannedSession[], type: PlannedSession['type']): PlannedSession => {
  const found = byType(sessions, type);
  expect(found).toHaveLength(1);
  return found[0] as PlannedSession;
};

describe('planWeek with the seed data', () => {
  it('first plan: intervals at L2 and 11 km/h, a 45 min long run, 4 runs', () => {
    const { week, state } = planWeek(SEED_SETTINGS, SEED_STATE, [], MON);

    expect(week.sessions.map((s) => [s.date, s.type])).toEqual([
      ['2026-12-07', 'intervals'],
      ['2026-12-09', 'easy'],
      ['2026-12-11', 'easy'],
      ['2026-12-13', 'long'],
    ]);
    const intervals = only(week.sessions, 'intervals');
    expect(intervals.intervalLevel).toBe(2);
    expect(intervals.blocks.filter((b) => b.label === 'rep').every((b) => b.speedKmh === 11)).toBe(true);
    expect(minutesOf(only(week.sessions, 'long'))).toBe(45);
    expect(byType(week.sessions, 'easy').map(minutesOf)).toEqual([30, 30]);
    expect(week.plannedMin).toBe(137.5);
    expect(week.deload).toBe(false);
    expect(state.weekIndex).toBe(1);
    expect(state.baselineWeekMin).toBe(137.5);
  });

  it('plans from the Monday of whatever date it is given', () => {
    expect(planWeek(SEED_SETTINGS, SEED_STATE, [], '2026-12-10').week.weekStart).toBe(MON);
  });

  it('adds the 5th run from 14 Dec and trims easy runs to stay within +10%', () => {
    const first = planWeek(SEED_SETTINGS, SEED_STATE, [], MON);
    const { week } = planWeek(SEED_SETTINGS, first.state, [], '2026-12-14');

    expect(week.sessions).toHaveLength(5);
    expect(week.plannedMin).toBeLessThanOrEqual(137.5 * 1.1);
    const easy = byType(week.sessions, 'easy');
    expect(easy).toHaveLength(3);
    expect(easy.every((s) => minutesOf(s) >= 20)).toBe(true);
    expect(easy.filter((s) => s.reason?.includes('10%')).length).toBeGreaterThan(0);
  });

  it('makes the easy run the day after intervals 5 min shorter', () => {
    const { week } = planWeek(settingsWith({ runsPerWeek: 5 }), SEED_STATE, [], MON);
    expect(byType(week.sessions, 'easy').map((s) => [s.date, minutesOf(s)])).toEqual([
      ['2026-12-08', 25],
      ['2026-12-09', 30],
      ['2026-12-11', 30],
    ]);
  });

  it('drops Tuesday and Friday in a 3-run week', () => {
    const { week } = planWeek(settingsWith({ runsPerWeek: 3, runsPerWeekFrom: undefined }), SEED_STATE, [], MON);
    expect(week.sessions.map((s) => s.date)).toEqual(['2026-12-07', '2026-12-09', '2026-12-13']);
  });
});

describe('planWeek: interval progression', () => {
  it('an effort-8 check-in moves the next interval session from L2 to L3', () => {
    const first = planWeek(SEED_SETTINGS, SEED_STATE, [], MON);
    const log = makeLog({ date: MON, type: 'intervals', effort: 8 });
    const checkedIn = applyCheckIn(first.state, log).state;

    const { week, state } = planWeek(SEED_SETTINGS, checkedIn, [log], '2026-12-14');
    const intervals = only(week.sessions, 'intervals');
    expect(intervals.intervalLevel).toBe(3);
    expect(intervals.reason).toMatch(/L3/);
    expect(state.intervalReason).toBeUndefined();
  });
});

describe('planWeek: long and easy run volume', () => {
  const noInjury = settingsWith({ injuryFlag: false });
  const goodLong = (date = '2026-12-13', over: Partial<Log> = {}): Log =>
    makeLog({ date, type: 'long', effort: 4, ...over });

  it('adds 5 min to the long run when the last one felt ≤ 5/10 with no pain', () => {
    const { week, state } = planWeek(noInjury, stateWith({ weekIndex: 1 }), [goodLong()], '2026-12-14');
    const long = only(week.sessions, 'long');
    expect(minutesOf(long)).toBe(50);
    expect(long.reason).toMatch(/50 min.*4\/10/);
    expect(state.longRunMin).toBe(50);
    expect(state.longRunGrowthStreak).toBe(1);
  });

  it.each([
    ['effort 6', { effort: 6 }],
    ['mild pain', { pain: 'mild' as const }],
    ['no effort given', { effort: undefined }],
    ['partial', { status: 'partial' as const }],
  ])('does not grow the long run after %s', (_label, over) => {
    const { state } = planWeek(noInjury, stateWith({ weekIndex: 1 }), [goodLong('2026-12-13', over)], '2026-12-14');
    expect(state.longRunMin).toBe(45);
    expect(state.longRunGrowthStreak).toBe(0);
  });

  it('ignores a long run from before last week', () => {
    const { state } = planWeek(noInjury, stateWith({ weekIndex: 1 }), [goodLong('2026-12-06')], '2026-12-14');
    expect(state.longRunMin).toBe(45);
  });

  it('keeps the long run at 45 min or less and adds no time while the injury flag is on', () => {
    const { week, state } = planWeek(SEED_SETTINGS, stateWith({ longRunMin: 50, weekIndex: 1 }), [goodLong()], '2026-12-14');
    expect(minutesOf(only(week.sessions, 'long'))).toBe(45);
    expect(state.longRunMin).toBe(50);
  });

  it('caps the long run at 75 min', () => {
    const { state } = planWeek(noInjury, stateWith({ longRunMin: 75, weekIndex: 1 }), [goodLong()], '2026-12-14');
    expect(state.longRunMin).toBe(75);
  });

  it('adds 5 min to easy runs after two long-run increases in a row', () => {
    const start = stateWith({ weekIndex: 1, longRunMin: 50, longRunGrowthStreak: 1 });
    const { week, state } = planWeek(noInjury, start, [goodLong()], '2026-12-14');

    expect(state.longRunMin).toBe(55);
    expect(state.easyRunMin).toBe(35);
    expect(state.longRunGrowthStreak).toBe(0);
    const wed = week.sessions.find((s) => s.date === '2026-12-16');
    expect(minutesOf(wed)).toBe(35);
    expect(wed?.reason).toMatch(/35 min/);
  });

  it('caps easy runs at 40 min', () => {
    const start = stateWith({ weekIndex: 1, easyRunMin: 40, longRunGrowthStreak: 1 });
    expect(planWeek(noInjury, start, [goodLong()], '2026-12-14').state.easyRunMin).toBe(40);
  });
});

describe('planWeek: deload weeks', () => {
  const settings = settingsWith({ injuryFlag: false, runsPerWeek: 5 });

  it('every 4th week has 25% less running time and intervals one level down', () => {
    const normal = planWeek(settings, stateWith({ weekIndex: 4, intervalLevel: 3 }), [], MON).week;
    const { week, state } = planWeek(settings, stateWith({ weekIndex: 3, intervalLevel: 3, baselineWeekMin: 150 }), [], MON);

    expect(week.deload).toBe(true);
    expect(only(week.sessions, 'intervals').intervalLevel).toBe(2);
    expect(week.plannedMin).toBeLessThanOrEqual(normal.plannedMin * 0.75);
    expect(week.plannedMin).toBeGreaterThan(normal.plannedMin * 0.75 - 5);
    expect(state.intervalLevel).toBe(3);
    expect(state.baselineWeekMin).toBe(150);
    expect(week.sessions.every((s) => s.reason?.includes('Deload'))).toBe(true);
  });

  it('compares the week after a deload with the last normal week', () => {
    const { week } = planWeek(settings, stateWith({ weekIndex: 4, baselineWeekMin: 150 }), [], MON);
    expect(week.deload).toBe(false);
    expect(week.plannedMin).toBeGreaterThan(150 * 0.75 * 1.1);
    expect(week.plannedMin).toBeLessThanOrEqual(165);
  });
});

describe('planWeek: pain and time off', () => {
  const settings = settingsWith({ injuryFlag: false, runsPerWeek: 5 });

  it('adds no volume while it is frozen after mild pain', () => {
    const state = stateWith({ weekIndex: 1, baselineWeekMin: 130, volumeFrozenUntil: '2026-12-16' });
    const longLog = makeLog({ date: '2026-12-13', type: 'long', effort: 4 });
    const { week, state: next } = planWeek(settings, state, [longLog], '2026-12-14');

    expect(week.plannedMin).toBeLessThanOrEqual(130);
    expect(next.longRunMin).toBe(45);
  });

  it('drops one run and cuts 20% while load is reduced after two mild pains', () => {
    const state = stateWith({ weekIndex: 1, baselineWeekMin: 150, reducedLoadSince: '2026-12-10' });
    const { week } = planWeek(settings, state, [], '2026-12-14');

    expect(week.reducedLoad).toBe(true);
    expect(week.sessions).toHaveLength(4);
    expect(week.plannedMin).toBeLessThanOrEqual(120);
  });

  it('after 14+ days without running: interval level down one and 20% less time', () => {
    const lastRun = makeLog({ date: '2026-11-22', type: 'easy' });
    const state = stateWith({ weekIndex: 2, intervalLevel: 3, baselineWeekMin: 150 });
    const { week, state: next } = planWeek(settings, state, [lastRun], '2026-12-14');

    expect(next.intervalLevel).toBe(2);
    const intervals = only(week.sessions, 'intervals');
    expect(intervals.intervalLevel).toBe(2);
    expect(intervals.reason).toMatch(/21 days without running/);
    expect(week.plannedMin).toBeLessThanOrEqual(120);
  });

  it('cuts one break only once, even when two empty weeks are planned', () => {
    const lastRun = makeLog({ date: '2026-11-22', type: 'easy' });
    const state = stateWith({ weekIndex: 1, intervalLevel: 4, baselineWeekMin: 150 });
    const first = planWeek(settings, state, [lastRun], '2026-12-07');
    const second = planWeek(settings, first.state, [lastRun], '2026-12-14');

    expect(first.state.intervalLevel).toBe(3);
    expect(second.state.intervalLevel).toBe(3);
    expect(second.week.plannedMin).toBeGreaterThan(first.week.plannedMin);
  });

  it('refuses settings that would break the hard rules', () => {
    const bad = settingsWith({ preferredDays: { ...SEED_SETTINGS.preferredDays, long: [1], easy: [2, 4, 5] } });
    expect(() => planWeek(bad, SEED_STATE, [], MON)).toThrow(/48 h/);
  });

  it('keeps the interval level after a shorter break', () => {
    const lastRun = makeLog({ date: '2026-12-04', type: 'easy' });
    const { state } = planWeek(settings, stateWith({ intervalLevel: 3 }), [lastRun], '2026-12-14');
    expect(state.intervalLevel).toBe(3);
  });
});

describe('planWeek over many weeks', () => {
  function simulate(settings: Settings, weeks: number) {
    let state = SEED_STATE;
    let logs: Log[] = [];
    let lastNormalMin: number | undefined;
    const results = [];
    for (let i = 0; i < weeks; i++) {
      const { week, state: planned } = planWeek(settings, state, logs, addDays(MON, 7 * i));
      results.push({ week, lastNormalMin });
      if (!week.deload) lastNormalMin = week.plannedMin;
      state = planned;
      for (const session of week.sessions) {
        const effort = session.type === 'intervals' ? 8 : 4;
        const log = makeLog({
          date: session.date,
          type: session.type,
          sessionId: session.id,
          effort,
          intervalLevel: session.intervalLevel,
        });
        state = applyCheckIn(state, log, logs).state;
        logs = [...logs, log];
      }
    }
    return { results, state };
  }

  it.each([
    ['injury flag on', SEED_SETTINGS],
    ['injury flag off', settingsWith({ injuryFlag: false })],
  ])('never plans more than +10%% over the last normal week and keeps the hard rules (%s)', (_label, settings) => {
    const { results } = simulate(settings, 16);
    for (const { week, lastNormalMin } of results) {
      if (lastNormalMin !== undefined) expect(week.plannedMin).toBeLessThanOrEqual(lastNormalMin * 1.1 + 1e-9);
      expect(checkHardRules(week.sessions)).toEqual([]);
    }
  });

  it('never skips an interval level, including around deload weeks', () => {
    const { results } = simulate(SEED_SETTINGS, 16);
    const levels = results
      .filter(({ week }) => !week.deload)
      .map(({ week }) => byType(week.sessions, 'intervals')[0]?.intervalLevel ?? 0);
    levels.slice(1).forEach((level, i) => {
      const previous = levels[i] ?? 0;
      const resetAfterTop = previous === 7 && level === 4;
      expect(resetAfterTop || level - previous <= 1).toBe(true);
    });
  });

  it('still progresses when every session goes well', () => {
    const { state } = simulate(settingsWith({ injuryFlag: false }), 16);
    expect(state.longRunMin).toBeGreaterThan(45);
    expect(state.intervalSpeedKmh).toBeGreaterThan(11);
  });
});
