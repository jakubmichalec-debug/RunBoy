import { planWeek } from './plan';
import { canMove, moveSession, reschedule } from './reschedule';
import { checkHardRules } from './rules';
import { SEED_STATE } from './seed';
import { deepFreeze, MON, settingsWith } from './testing';
import type { PlannedSession, Settings } from './types';

const planFor = (settings: Settings): PlannedSession[] => planWeek(settings, SEED_STATE, [], MON).week.sessions;
const fiveRuns = settingsWith({ runsPerWeek: 5 });
const fourRuns = settingsWith({ runsPerWeek: 4, runsPerWeekFrom: undefined });
const active = (sessions: PlannedSession[]) => sessions.filter((s) => s.status === 'planned' || s.status === 'done');
const activeOn = (sessions: PlannedSession[], date: string) => active(sessions).filter((s) => s.date === date);

describe('reschedule after a skip', () => {
  it('moves skipped Monday intervals to Tuesday, replacing the easy run', () => {
    const plan = planFor(fiveRuns);
    const result = reschedule(plan, `${MON}-intervals`, MON);

    expect(activeOn(result, '2026-12-08').map((s) => s.type)).toEqual(['intervals']);
    expect(result.find((s) => s.id === `${MON}-intervals`)?.status).toBe('moved');
    const moved = activeOn(result, '2026-12-08')[0];
    expect(moved?.reason).toMatch(/Moved from Mon 7 Dec.*replaces/);
    expect(checkHardRules(result)).toEqual([]);
  });

  it('moves skipped intervals onto a rest day in a 4-run week', () => {
    const result = reschedule(planFor(fourRuns), `${MON}-intervals`, MON);
    expect(activeOn(result, '2026-12-08').map((s) => s.type)).toEqual(['intervals']);
    expect(active(result)).toHaveLength(4);
  });

  it('never moves intervals next to the long run', () => {
    const longOnWed = settingsWith({
      runsPerWeek: 5,
      preferredDays: { ...fiveRuns.preferredDays, intervals: [0], long: [2], easy: [4, 5, 6] },
    });
    const result = reschedule(planFor(longOnWed), `${MON}-intervals`, MON);

    expect(activeOn(result, '2026-12-11').map((s) => s.type)).toEqual(['intervals']);
    expect(checkHardRules(result)).toEqual([]);
  });

  it('drops the intervals this week when no day fits', () => {
    const result = reschedule(planFor(fourRuns), `${MON}-intervals`, '2026-12-12');
    const original = result.find((s) => s.id === `${MON}-intervals`);

    expect(original?.status).toBe('skipped');
    expect(original?.reason).toMatch(/dropped/);
    expect(active(result).filter((s) => s.type === 'intervals')).toHaveLength(0);
  });

  it('drops a skipped easy run without a make-up', () => {
    const plan = planFor(fiveRuns);
    const result = reschedule(plan, '2026-12-09-easy', '2026-12-09');

    expect(result.find((s) => s.id === '2026-12-09-easy')?.status).toBe('skipped');
    expect(active(result)).toHaveLength(4);
    expect(result).toHaveLength(plan.length);
  });

  it('drops a skipped Sunday long run', () => {
    const result = reschedule(planFor(fiveRuns), '2026-12-13-long', '2026-12-13');
    expect(result.find((s) => s.id === '2026-12-13-long')?.status).toBe('skipped');
  });

  it('moves a skipped long run to the next day that is 48 h after intervals', () => {
    const longOnThu = settingsWith({
      runsPerWeek: 5,
      preferredDays: { ...fiveRuns.preferredDays, intervals: [0], long: [3], easy: [2, 5, 6] },
    });
    const result = reschedule(planFor(longOnThu), '2026-12-10-long', '2026-12-10');
    expect(activeOn(result, '2026-12-11').map((s) => s.type)).toEqual(['long']);
  });

  it('keeps the replaced easy run in the plan, marked skipped with a reason', () => {
    const result = reschedule(planFor(fiveRuns), `${MON}-intervals`, MON);
    const replaced = result.find((s) => s.id === '2026-12-08-easy');
    expect(replaced?.status).toBe('skipped');
    expect(replaced?.reason).toMatch(/Replaced by intervals moved from Mon 7 Dec/);
  });

  it('throws for an unknown session', () => {
    expect(() => reschedule(planFor(fiveRuns), 'nope', MON)).toThrow(/nope/);
  });

  it('refuses to skip a session that is already done', () => {
    const plan = planFor(fiveRuns).map((s) => (s.date === MON ? { ...s, status: 'done' as const } : s));
    expect(() => reschedule(plan, `${MON}-intervals`, MON)).toThrow(/planned/);
  });

  it('does not mutate the plan', () => {
    const plan = deepFreeze(planFor(fiveRuns));
    expect(() => reschedule(plan, `${MON}-intervals`, MON)).not.toThrow();
  });
});

describe('canMove and moveSession', () => {
  const plan = planFor(fourRuns); // Mon intervals, Wed easy, Fri easy, Sun long

  it('allows a move that keeps the hard rules', () => {
    expect(canMove(plan, '2026-12-09-easy', '2026-12-10')).toEqual({ ok: true });
  });

  it('refuses a day that already has a session', () => {
    const check = canMove(plan, '2026-12-09-easy', '2026-12-11');
    expect(check).toEqual({ ok: false, reason: expect.stringMatching(/Fri 11 Dec already has/) });
  });

  it('refuses moving intervals next to the long run, with the reason', () => {
    const check = canMove(plan, `${MON}-intervals`, '2026-12-12');
    expect(check).toEqual({ ok: false, reason: expect.stringMatching(/48 h/) });
  });

  it('refuses dates in the past or outside the week', () => {
    expect(canMove(plan, '2026-12-09-easy', '2026-12-08', '2026-12-09').ok).toBe(false);
    expect(canMove(plan, '2026-12-09-easy', '2026-12-15').ok).toBe(false);
  });

  it('refuses moving a session that is not planned', () => {
    const done = plan.map((s) => (s.type === 'easy' ? { ...s, status: 'done' as const } : s));
    expect(canMove(done, '2026-12-09-easy', '2026-12-10').ok).toBe(false);
    expect(canMove(plan, 'nope', '2026-12-10').ok).toBe(false);
  });

  it('"Do it today" moves a future session to today with a reason', () => {
    const result = moveSession(plan, '2026-12-09-easy', '2026-12-08', '2026-12-08');
    const moved = result.find((s) => s.id === '2026-12-09-easy');

    expect(moved?.date).toBe('2026-12-08');
    expect(moved?.reason).toMatch(/Moved from Wed 9 Dec/);
    expect(checkHardRules(result)).toEqual([]);
  });

  it('throws when the move breaks a rule', () => {
    expect(() => moveSession(plan, `${MON}-intervals`, '2026-12-12')).toThrow(/48 h/);
  });
});
