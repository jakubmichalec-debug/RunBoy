import 'fake-indexeddb/auto';
import { SEED_SETTINGS, SEED_STATE, type Log, type PlannedSession } from '../engine';
import { RunBoyDb } from './db';
import { loadSnapshot, moveSessionTo, recordCheckIn, saveSettings, skipSession } from './store';
import { todayView } from './views';

const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';

let db: RunBoyDb;
let counter = 0;

beforeEach(() => {
  counter += 1;
  db = new RunBoyDb(`runboy-test-${counter}`);
});

afterEach(async () => {
  await db.delete();
});

const find = (sessions: readonly PlannedSession[], type: string): PlannedSession => {
  const s = sessions.find((x) => x.type === type && x.status === 'planned');
  if (!s) throw new Error(`no planned ${type}`);
  return s;
};

const doneLog = (session: PlannedSession, effort: number, extra: Partial<Log> = {}): Log => ({
  id: `log-${session.id}`,
  sessionId: session.id,
  date: session.date,
  type: session.type,
  status: 'done',
  completedSec: session.blocks.reduce((s, b) => s + b.durationSec, 0),
  effort,
  pain: 'none',
  ...(session.intervalLevel !== undefined ? { intervalLevel: session.intervalLevel } : {}),
  ...extra,
});

describe('loadSnapshot', () => {
  it('seeds a fresh install and plans the first week with intervals at L2, 11 km/h and a 45 min long run', async () => {
    const snap = await loadSnapshot(db, TUE);
    expect(snap.week.weekStart).toBe(MON);
    const intervals = find(snap.sessions, 'intervals');
    expect(intervals.intervalLevel).toBe(2);
    expect(intervals.blocks.find((b) => b.label === 'rep')?.speedKmh).toBe(11);
    const long = find(snap.sessions, 'long');
    expect(long.blocks[0]?.durationSec).toBe(45 * 60);
    expect(snap.state.weekIndex).toBe(SEED_STATE.weekIndex + 1);
  });

  it('plans each week only once', async () => {
    const first = await loadSnapshot(db, TUE);
    const again = await loadSnapshot(db, WED);
    expect(again.week).toEqual(first.week);
    expect(again.state.weekIndex).toBe(first.state.weekIndex);
    expect(await db.weeks.count()).toBe(1);
  });

  it('plans the next week when a new week starts', async () => {
    await loadSnapshot(db, TUE);
    const next = await loadSnapshot(db, '2026-12-14');
    expect(next.week.weekStart).toBe('2026-12-14');
    expect(next.state.weekIndex).toBe(2);
    expect(await db.weeks.count()).toBe(2);
  });
});

describe('recordCheckIn', () => {
  it('moves the next interval session from L2 to L3 after effort 8 with no pain, and says why', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    const result = await recordCheckIn(db, intervals, doneLog(intervals, 8));
    expect(result.state.intervalLevel).toBe(3);
    expect(result.changes.join(' ')).toMatch(/L3/);

    const after = await loadSnapshot(db, TUE);
    expect(after.sessions.find((s) => s.id === intervals.id)?.status).toBe('done');
    expect(after.logs).toHaveLength(1);
    expect(after.state.intervalLevel).toBe(3);
  });

  it('swaps upcoming runs for cross-training after sharp pain, with a reason on each', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    const result = await recordCheckIn(db, intervals, doneLog(intervals, 9, { pain: 'sharp', painLocation: 'shins' }));
    expect(result.alerts.length).toBeGreaterThan(0);

    const after = await loadSnapshot(db, TUE);
    const upcoming = after.sessions.filter((s) => s.date >= TUE && s.status === 'planned');
    expect(upcoming.length).toBeGreaterThan(0);
    for (const s of upcoming) {
      expect(s.type).toBe('cross');
      expect(s.reason).toMatch(/sharp pain/);
    }
  });

  it('freezes volume for 7 days after mild pain', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    const result = await recordCheckIn(db, intervals, doneLog(intervals, 8, { pain: 'mild', painLocation: 'knee' }));
    expect(result.state.volumeFrozenUntil).toBe('2026-12-14');
  });

  it('refuses a skipped log and a log for another session', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    await expect(recordCheckIn(db, intervals, { ...doneLog(intervals, 8), status: 'skipped' })).rejects.toThrow(/skip/);
    await expect(recordCheckIn(db, intervals, { ...doneLog(intervals, 8), sessionId: 'other' })).rejects.toThrow(/belong/);
  });

  it('refuses a second check-in for the same session, so the rules never apply twice', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    await recordCheckIn(db, intervals, doneLog(intervals, 8));
    await expect(recordCheckIn(db, intervals, { ...doneLog(intervals, 8), id: 'second' })).rejects.toThrow(/already has a check-in/);
    const after = await loadSnapshot(db, MON);
    expect(after.state.intervalLevel).toBe(3);
    expect(after.logs).toHaveLength(1);
  });

  it('refuses a session that is no longer in the plan and saves nothing', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    const ghost = { ...intervals, id: 'ghost' };
    await expect(recordCheckIn(db, ghost, doneLog(ghost, 8))).rejects.toThrow(/no longer/);
    expect(await db.logs.count()).toBe(0);
    expect((await loadSnapshot(db, MON)).state.intervalLevel).toBe(2);
  });
});

describe('skipSession', () => {
  it('moves skipped Monday intervals to a later day that keeps 48 h from the long run', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    const result = await skipSession(db, intervals.id, intervals.date, MON, 'skip-1');
    const moved = result.sessions.find((s) => s.type === 'intervals' && s.status === 'planned');
    expect(moved?.date).toBe('2026-12-08');
    expect(result.message).toBe('Intervals moved to Tue 8 Dec.');

    const after = await loadSnapshot(db, TUE);
    expect(after.logs.map((l) => l.status)).toEqual(['skipped']);
    expect(todayView(after.sessions, TUE).session?.type).toBe('intervals');
  });

  it('drops a skipped easy run without making it up', async () => {
    const snap = await loadSnapshot(db, MON);
    const easy = find(snap.sessions, 'easy');
    const result = await skipSession(db, easy.id, easy.date, MON, 'skip-2');
    expect(result.message).toBe('Easy run skipped. It is not made up.');
    expect(result.sessions.find((s) => s.id === easy.id)?.status).toBe('skipped');
  });

  it('drops the long run when no later day fits', async () => {
    const snap = await loadSnapshot(db, MON);
    const long = find(snap.sessions, 'long');
    const result = await skipSession(db, long.id, long.date, long.date, 'skip-3');
    expect(result.message).toMatch(/Long run dropped this week/);
  });

  it('throws for a session that is not in the week', async () => {
    await loadSnapshot(db, MON);
    await expect(skipSession(db, 'nope', MON, MON, 'skip-4')).rejects.toThrow(/no longer/);
  });

  it('throws when the week was never planned', async () => {
    await expect(skipSession(db, 'nope', '2027-03-01', '2027-03-01', 'skip-5')).rejects.toThrow(/No plan/);
  });
});

describe('moveSessionTo', () => {
  it('moves a missed Monday session to today when the hard rules allow it', async () => {
    const snap = await loadSnapshot(db, TUE);
    const intervals = find(snap.sessions, 'intervals');
    const message = await moveSessionTo(db, intervals.id, intervals.date, TUE, TUE);
    expect(message).toBe('Intervals moved to Tue 8 Dec.');
    const after = await loadSnapshot(db, TUE);
    expect(todayView(after.sessions, TUE).session?.id).toBe(intervals.id);
  });

  it('checks moves against the week as shown: a run dropped after two mild pains frees its day', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    await recordCheckIn(db, intervals, doneLog(intervals, 8, { pain: 'mild', painLocation: 'shins' }));
    const wed = find((await loadSnapshot(db, WED)).sessions, 'easy');
    await recordCheckIn(db, wed, doneLog(wed, 5, { pain: 'mild', painLocation: 'shins' }));

    const after = await loadSnapshot(db, WED);
    const fri = after.movable.find((s) => s.date === '2026-12-11');
    expect(fri?.status).toBe('skipped');
    expect(after.week.sessions.find((s) => s.id === fri?.id)?.status).toBe('planned');

    const long = find(after.movable, 'long');
    await expect(moveSessionTo(db, long.id, long.date, '2026-12-11', WED)).resolves.toMatch(/moved to Fri 11 Dec/); // shown as an easy run: mild pain makes the next run easy-only
  });

  it('refuses a move that breaks a hard rule and explains why', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    await expect(moveSessionTo(db, intervals.id, intervals.date, '2026-12-12', MON)).rejects.toThrow(/48/);
  });
});

describe('saveSettings', () => {
  it('saves settings and re-plans the rest of the week on the new days', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    await recordCheckIn(db, intervals, doneLog(intervals, 9));
    const settings = { ...snap.settings, preferredDays: { ...snap.settings.preferredDays, long: [5], easy: [3, 6, 1] } };

    const message = await saveSettings(db, settings, snap.state.intervalSpeedKmh, WED);
    const after = await loadSnapshot(db, WED);

    expect(message).toBe('Settings saved. The rest of this week is planned with them.');
    expect(after.settings).toEqual(settings);
    expect(after.sessions.map((s) => [s.date, s.type, s.status])).toEqual([
      [MON, 'intervals', 'done'],
      ['2026-12-10', 'easy', 'planned'],
      ['2026-12-12', 'long', 'planned'],
      ['2026-12-13', 'easy', 'planned'],
    ]);
  });

  it('sets a new interval speed with a reason on the next interval session', async () => {
    const snap = await loadSnapshot(db, MON);
    await saveSettings(db, snap.settings, 11.5, MON);
    const after = await loadSnapshot(db, MON);
    const intervals = find(after.sessions, 'intervals');
    expect(after.state.intervalSpeedKmh).toBe(11.5);
    expect(intervals.blocks.find((b) => b.label === 'rep')?.speedKmh).toBe(11.5);
    expect(intervals.reason).toBe('Interval speed set to 11.5 km/h in Settings.');
  });

  it('says which session could not be placed', async () => {
    const snap = await loadSnapshot(db, MON);
    const intervals = find(snap.sessions, 'intervals');
    await recordCheckIn(db, intervals, doneLog(intervals, 9));
    const settings = { ...snap.settings, preferredDays: { ...snap.settings.preferredDays, intervals: [4], long: [1], easy: [2, 3, 5] } };
    const message = await saveSettings(db, settings, snap.state.intervalSpeedKmh, TUE);
    expect(message).toMatch(/^Settings saved\. Long run not planned on Tue 8 Dec/);
  });

  it('only stores settings when no week is planned yet', async () => {
    const message = await saveSettings(db, { ...SEED_SETTINGS, maxHr: 190 }, 11, MON);
    expect(message).toBe('Settings saved.');
    expect((await db.settings.toArray())[0]?.value.maxHr).toBe(190);
    expect(await db.weeks.count()).toBe(0);
  });
});
