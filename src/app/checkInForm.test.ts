import { buildSession, SEED_SETTINGS, SEED_STATE, type PlannedSession } from '../engine';
import { buildLog, intervalCompletedSec, validateCheckIn, type CheckInForm } from './checkInForm';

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

const done: CheckInForm = { status: 'done', effort: 8, pain: 'none' };

describe('validateCheckIn', () => {
  it('accepts a plain done check-in', () => {
    expect(validateCheckIn(done, intervals)).toEqual([]);
  });

  it('needs an effort from 1 to 10 and a location for pain', () => {
    expect(validateCheckIn({ ...done, effort: 0 }, easy)).toContain('Effort must be 1 to 10.');
    expect(validateCheckIn({ ...done, pain: 'mild' }, easy)).toContain('Pick where it hurts.');
  });

  it('needs reps or minutes for a partial session, below a full session', () => {
    expect(validateCheckIn({ ...done, status: 'partial' }, intervals)[0]).toMatch(/Reps done must be 0 to 4/);
    expect(validateCheckIn({ ...done, status: 'partial', repsDone: 5 }, intervals)).not.toEqual([]);
    expect(validateCheckIn({ ...done, status: 'partial', repsDone: 3 }, intervals)).toEqual([]);
    expect(validateCheckIn({ ...done, status: 'partial' }, easy)[0]).toMatch(/Minutes done must be 1 to 30/);
    expect(validateCheckIn({ ...done, status: 'partial', minutesDone: 20 }, easy)).toEqual([]);
  });

  it('checks heart rate, speed and note limits', () => {
    expect(validateCheckIn({ ...done, avgHr: 20 }, easy)[0]).toMatch(/Heart rate/);
    expect(validateCheckIn({ ...done, avgHr: 160, maxHr: 150 }, easy)[0]).toMatch(/Average heart rate/);
    expect(validateCheckIn({ ...done, speedKmh: 40 }, easy)[0]).toMatch(/Speed/);
    expect(validateCheckIn({ ...done, speedKmh: Number.NaN }, easy)[0]).toMatch(/Speed/);
    expect(validateCheckIn({ ...done, note: 'x'.repeat(501) }, easy)[0]).toMatch(/note/);
  });
});

describe('intervalCompletedSec', () => {
  it('counts warm-up, strides, finished reps and the jogs between them, but no cool-down', () => {
    const blocks = intervals.blocks;
    const warmupAndStrides = 600 + 4 * 60;
    expect(intervalCompletedSec(blocks, 0)).toBe(warmupAndStrides);
    expect(intervalCompletedSec(blocks, 2)).toBe(warmupAndStrides + 2 * 90 + 1 * 90);
  });
});

describe('buildLog', () => {
  it('builds a done interval log with the level that was run', () => {
    const log = buildLog(intervals, done, 'id-1');
    expect(log).toMatchObject({ id: 'id-1', sessionId: intervals.id, date: '2026-12-07', type: 'intervals', status: 'done', effort: 8, intervalLevel: 2 });
    expect(log.completedSec).toBe(intervals.blocks.reduce((s, b) => s + b.durationSec, 0));
    expect(log.speedKmh).toBeUndefined();
    expect(log.painLocation).toBeUndefined();
  });

  it('builds a partial easy log with the planned speed, HR and a trimmed note', () => {
    const log = buildLog(easy, { ...done, status: 'partial', minutesDone: 20, avgHr: 145, maxHr: 158, pain: 'mild', painLocation: 'shins', note: '  tight calf ' }, 'id-2');
    expect(log).toMatchObject({ status: 'partial', completedSec: 1200, speedKmh: 7, avgHr: 145, maxHr: 158, pain: 'mild', painLocation: 'shins', note: 'tight calf' });
  });

  it('records reps done on a partial interval session and an entered speed', () => {
    const log = buildLog(intervals, { ...done, status: 'partial', repsDone: 3, speedKmh: 10.5 }, 'id-3');
    expect(log.repsDone).toBe(3);
    expect(log.speedKmh).toBe(10.5);
  });

  it('throws when the form is not valid', () => {
    expect(() => buildLog(easy, { ...done, effort: 11 }, 'id-4')).toThrow('Effort must be 1 to 10.');
  });
});
