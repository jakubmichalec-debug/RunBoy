import { buildSession, SEED_SETTINGS, SEED_STATE, type PlannedSession } from '../engine';
import {
  beepSchedule,
  beepsDue,
  elapsedSec,
  endEarlyAnswers,
  parseWorkout,
  pauseWorkout,
  positionAt,
  resumeWorkout,
  startWorkout,
  workoutStore,
} from './workout';

const intervals: PlannedSession = {
  id: '2026-12-07-intervals',
  date: '2026-12-07',
  type: 'intervals',
  status: 'planned',
  intervalLevel: 2,
  blocks: buildSession('intervals', SEED_STATE),
};
const easy: PlannedSession = {
  id: '2026-12-09-easy',
  date: '2026-12-09',
  type: 'easy',
  status: 'planned',
  blocks: buildSession('easy', SEED_STATE, { settings: SEED_SETTINGS }),
};

const T0 = Date.UTC(2026, 11, 7, 17, 0, 0);
const sec = (s: number) => T0 + s * 1000;

describe('elapsed time from timestamps', () => {
  it('counts wall-clock time since start, so a locked screen or reload loses nothing', () => {
    const w = startWorkout(intervals, T0);
    expect(elapsedSec(w, sec(125))).toBe(125);
    // Reloaded from storage 10 minutes later: still exact.
    const restored = parseWorkout(JSON.stringify(w), sec(725));
    expect(restored && elapsedSec(restored, sec(725))).toBe(725);
  });

  it('excludes paused time, across several pauses', () => {
    let w = startWorkout(intervals, T0);
    w = pauseWorkout(w, sec(60));
    expect(elapsedSec(w, sec(500))).toBe(60);
    expect(pauseWorkout(w, sec(90))).toBe(w); // pausing twice keeps the first pause
    w = resumeWorkout(w, sec(100));
    expect(elapsedSec(w, sec(130))).toBe(90);
    w = resumeWorkout(pauseWorkout(w, sec(130)), sec(200));
    expect(elapsedSec(w, sec(210))).toBe(100);
    expect(resumeWorkout(w, sec(300))).toBe(w); // resuming when running changes nothing
  });

  it('never goes negative when the clock jumps back', () => {
    expect(elapsedSec(startWorkout(easy, T0), T0 - 5000)).toBe(0);
  });
});

describe('positionAt', () => {
  const blocks = intervals.blocks; // 600 warm-up, 4 × (20 + 40) strides, 5 × 90 reps with 4 × 90 jogs, 300 cool-down

  it('starts in the warm-up with the first stride next', () => {
    const pos = positionAt(blocks, 0);
    expect(pos.block?.label).toBe('warmup');
    expect(pos.next?.label).toBe('stride');
    expect(pos.blockRemainingSec).toBe(600);
    expect(pos.totalSec).toBe(1950);
  });

  it('numbers the reps and counts the ones finished', () => {
    const rep3 = 600 + 240 + 2 * 180 + 10;
    const pos = positionAt(blocks, rep3);
    expect(pos.block?.label).toBe('rep');
    expect(pos.repNumber).toBe(3);
    expect(pos.repsFinished).toBe(2);
    expect(pos.blockElapsedSec).toBe(10);
    expect(pos.blockRemainingSec).toBe(80);
    expect(pos.next?.label).toBe('recovery');
  });

  it('is finished at the end, with every rep counted', () => {
    const pos = positionAt(blocks, 5000);
    expect(pos).toMatchObject({ isFinished: true, elapsedSec: 1950, repsFinished: 5, index: blocks.length });
    expect(pos.block).toBeUndefined();
  });
});

describe('beeps', () => {
  it('beeps 3, 2 and 1 s before each change, then a change tone, and a finish tone at the end', () => {
    const schedule = beepSchedule(easy.blocks);
    expect(schedule).toEqual([
      { atSec: 1797, kind: 'count' },
      { atSec: 1798, kind: 'count' },
      { atSec: 1799, kind: 'count' },
      { atSec: 1800, kind: 'finish' },
    ]);
    const intervalBeeps = beepSchedule(intervals.blocks);
    expect(intervalBeeps.filter((b) => b.kind === 'change')).toHaveLength(intervals.blocks.length - 1);
    expect(intervalBeeps.slice(0, 4).map((b) => b.atSec)).toEqual([597, 598, 599, 600]);
  });

  it('plays only beeps reached since the last reading, and drops ones that are long overdue', () => {
    const schedule = beepSchedule(intervals.blocks);
    expect(beepsDue(schedule, 596.9, 597.2)).toEqual([{ atSec: 597, kind: 'count' }]);
    expect(beepsDue(schedule, 597.2, 597.5)).toEqual([]);
    // Reopened after the phone was locked through two changes: no burst of old beeps.
    expect(beepsDue(schedule, 590, 700)).toEqual([]);
  });

  it('skips the countdown on blocks of 3 s or less', () => {
    const tiny = [{ label: 'walk' as const, durationSec: 3, speedKmh: 6, inclinePct: 1 }];
    expect(beepSchedule(tiny)).toEqual([{ atSec: 3, kind: 'finish' }]);
  });
});

describe('end early', () => {
  it('fills in reps finished for an interval session', () => {
    expect(endEarlyAnswers(intervals.blocks, 600 + 240 + 2 * 180 + 10)).toMatchObject({ status: 'partial', repsDone: 2 });
  });

  it('treats all reps finished (only cool-down left) as done', () => {
    expect(endEarlyAnswers(intervals.blocks, 1950 - 100).status).toBe('done');
  });

  it('fills in whole minutes for a continuous run, at least 1', () => {
    expect(endEarlyAnswers(easy.blocks, 17 * 60 + 40)).toMatchObject({ status: 'partial', minutesDone: 17 });
    expect(endEarlyAnswers(easy.blocks, 20).minutesDone).toBe(1);
  });
});

describe('storage', () => {
  const memory = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
  };

  it('saves, loads and clears the active workout', () => {
    const store = workoutStore(memory(), 'w');
    expect(store.load(sec(60))).toBeUndefined();
    const w = pauseWorkout(startWorkout(intervals, T0), sec(30));
    expect(store.save(w)).toBe(true);
    expect(store.load(sec(60))).toEqual(w);
    store.clear();
    expect(store.load(sec(60))).toBeUndefined();
  });

  it('reports a refused save instead of throwing, and survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const store = workoutStore(broken, 'w');
    expect(store.save(startWorkout(intervals, T0))).toBe(false);
    expect(store.load(T0)).toBeUndefined();
    expect(() => store.clear()).not.toThrow();
  });

  it('does not bring back an abandoned workout or one with impossible times', () => {
    const w = startWorkout(intervals, T0);
    const twelveHours = 12 * 60 * 60 * 1000;
    expect(parseWorkout(JSON.stringify(w), T0 + twelveHours - 1)).toEqual(w);
    expect(parseWorkout(JSON.stringify(w), T0 + twelveHours + 1)).toBeUndefined();
    expect(parseWorkout(JSON.stringify(w), T0 - 5 * 60 * 1000)).toBeUndefined(); // started in the future
    expect(parseWorkout(JSON.stringify({ ...w, pausedMs: -1 }), T0)).toBeUndefined();
    expect(parseWorkout(JSON.stringify({ ...w, pausedAt: T0 - 1 }), T0)).toBeUndefined();
  });

  it('ignores malformed stored data instead of trusting it', () => {
    expect(parseWorkout('not json', T0)).toBeUndefined();
    expect(parseWorkout('null', T0)).toBeUndefined();
    expect(parseWorkout(JSON.stringify({ startedAt: 'x', pausedMs: 0, session: intervals }), T0)).toBeUndefined();
    expect(parseWorkout(JSON.stringify({ startedAt: T0, pausedMs: 0, pausedAt: 'x', session: intervals }), T0)).toBeUndefined();
    expect(parseWorkout(JSON.stringify({ startedAt: T0, pausedMs: 0, session: { id: 1 } }), T0)).toBeUndefined();
    expect(parseWorkout(JSON.stringify({ startedAt: T0, pausedMs: 0, session: { ...intervals, blocks: [{ label: 'rep' }] } }), T0)).toBeUndefined();
  });
});
