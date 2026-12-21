import { applyCheckIn } from './checkIn';
import { PHYSIO_NOTE } from './constants';
import { deepFreeze, makeLog, MON, stateWith } from './testing';
import type { Log } from './types';

const intervals = (over: Partial<Log> = {}): Log => makeLog({ date: MON, type: 'intervals', effort: 8, ...over });

describe('applyCheckIn: interval ladder', () => {
  it('moves up one level after effort ≤ 8 with no pain, with a reason', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 2 }), intervals({ effort: 8 }));

    expect(result.state.intervalLevel).toBe(3);
    expect(result.state.intervalReason).toMatch(/L3 \(4 × 2:00\).*8\/10/);
    expect(result.changes).toHaveLength(1);
  });

  it('keeps the level after effort 9', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 2 }), intervals({ effort: 9 }));
    expect(result.state.intervalLevel).toBe(2);
    expect(result.changes).toEqual([]);
  });

  it('keeps the level after one 10 and drops one level after a second 10 in a row', () => {
    const first = applyCheckIn(stateWith({ intervalLevel: 3 }), intervals({ effort: 10 }));
    expect(first.state.intervalLevel).toBe(3);
    expect(first.state.consecutiveTens).toBe(1);

    const second = applyCheckIn(first.state, intervals({ date: '2026-12-14', effort: 10 }));
    expect(second.state.intervalLevel).toBe(2);
    expect(second.state.consecutiveTens).toBe(0);
    expect(second.state.intervalReason).toMatch(/two 10\/10/);
  });

  it('resets the run of 10s after a lower effort', () => {
    const a = applyCheckIn(stateWith({ intervalLevel: 3 }), intervals({ effort: 10 }));
    const b = applyCheckIn(a.state, intervals({ effort: 9 }));
    const c = applyCheckIn(b.state, intervals({ effort: 10 }));
    expect(c.state.intervalLevel).toBe(3);
    expect(c.state.consecutiveTens).toBe(1);
  });

  it('never drops below L1', () => {
    const a = applyCheckIn(stateWith({ intervalLevel: 1, consecutiveTens: 1 }), intervals({ effort: 10 }));
    expect(a.state.intervalLevel).toBe(1);
  });

  it('keeps the level when the reps were not finished', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 2 }), intervals({ status: 'partial', effort: 7 }));
    expect(result.state.intervalLevel).toBe(2);
  });

  it('keeps the level after mild pain', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 2 }), intervals({ effort: 7, pain: 'mild' }));
    expect(result.state.intervalLevel).toBe(2);
  });

  it('keeps the level when no effort was given', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 2 }), intervals({ effort: undefined }));
    expect(result.state.intervalLevel).toBe(2);
  });

  it('raises speed by 0.5 km/h and drops to L4 after L7 at effort ≤ 8', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 7, intervalSpeedKmh: 11 }), intervals({ effort: 7 }));
    expect(result.state.intervalLevel).toBe(4);
    expect(result.state.intervalSpeedKmh).toBe(11.5);
    expect(result.state.intervalReason).toMatch(/11\.5 km\/h/);
  });

  it('does not move up after a deload session run one level below the current level', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 5 }), intervals({ effort: 7, intervalLevel: 4 }));
    expect(result.state.intervalLevel).toBe(5);
    expect(result.changes).toEqual([]);
  });

  it('still counts a 10/10 at a deload level toward dropping a level', () => {
    const state = stateWith({ intervalLevel: 5, consecutiveTens: 1 });
    expect(applyCheckIn(state, intervals({ effort: 10, intervalLevel: 4 })).state.intervalLevel).toBe(4);
  });

  it('does not touch the ladder for other session types', () => {
    const result = applyCheckIn(stateWith({ intervalLevel: 2 }), makeLog({ date: MON, type: 'easy', effort: 3 }));
    expect(result.state.intervalLevel).toBe(2);
  });

  it('changes nothing for a skipped session', () => {
    const state = stateWith({ crossTrainingSince: '2026-12-01' });
    const result = applyCheckIn(state, intervals({ status: 'skipped', effort: undefined }));
    expect(result.state).toEqual(state);
    expect(result.changes).toEqual([]);
  });

  it('does not mutate the state or log it is given', () => {
    const state = deepFreeze(stateWith({ intervalLevel: 2 }));
    const log = deepFreeze(intervals({ pain: 'sharp' }));
    expect(() => applyCheckIn(state, log, [])).not.toThrow();
  });
});

describe('applyCheckIn: pain safeguards', () => {
  it('freezes volume for 7 days and makes the next run easy after mild pain', () => {
    const result = applyCheckIn(stateWith(), makeLog({ date: MON, type: 'easy', effort: 4, pain: 'mild' }));

    expect(result.state.volumeFrozenUntil).toBe('2026-12-14');
    expect(result.state.easyOnlyAfter).toBe(MON);
    expect(result.state.reducedLoadSince).toBeUndefined();
    expect(result.changes.join(' ')).toMatch(/Mon 14 Dec/);
  });

  it('reduces load after two mild-pain check-ins within 7 days', () => {
    const earlier = makeLog({ date: '2026-12-03', type: 'easy', pain: 'mild' });
    const result = applyCheckIn(stateWith(), makeLog({ date: MON, type: 'easy', pain: 'mild' }), [earlier]);

    expect(result.state.reducedLoadSince).toBe(MON);
    expect(result.changes.join(' ')).toMatch(/20%/);
  });

  it('does not reduce load when the two mild pains are more than 7 days apart', () => {
    const earlier = makeLog({ date: '2026-11-29', type: 'easy', pain: 'mild' });
    const result = applyCheckIn(stateWith(), makeLog({ date: MON, type: 'easy', pain: 'mild' }), [earlier]);
    expect(result.state.reducedLoadSince).toBeUndefined();
  });

  it('keeps the later freeze date when pain repeats', () => {
    const state = stateWith({ volumeFrozenUntil: '2026-12-20' });
    const result = applyCheckIn(state, makeLog({ date: MON, type: 'easy', pain: 'mild' }));
    expect(result.state.volumeFrozenUntil).toBe('2026-12-20');
  });

  it('switches to cross-training and shows the physio note after sharp pain', () => {
    const result = applyCheckIn(stateWith(), intervals({ pain: 'sharp', painLocation: 'shins' }));

    expect(result.state.crossTrainingSince).toBe(MON);
    expect(result.state.volumeFrozenUntil).toBe('2026-12-14');
    expect(result.alerts).toContain(PHYSIO_NOTE);
    expect(result.changes.join(' ')).toMatch(/cross-training/i);
  });

  it('ends cross-training and reduced load after a pain-free check-in', () => {
    const state = stateWith({ crossTrainingSince: '2026-12-01', reducedLoadSince: '2026-12-02' });
    const result = applyCheckIn(state, makeLog({ date: MON, type: 'cross', pain: 'none', effort: 5 }));

    expect(result.state.crossTrainingSince).toBeUndefined();
    expect(result.state.reducedLoadSince).toBeUndefined();
    expect(result.changes).toHaveLength(2);
  });

  it('clears easy-only once the next run is done', () => {
    const state = stateWith({ easyOnlyAfter: MON });
    const result = applyCheckIn(state, makeLog({ date: '2026-12-09', type: 'easy', pain: 'none' }));
    expect(result.state.easyOnlyAfter).toBeUndefined();
  });

  it('keeps easy-only after a cross-training session, which is not a run', () => {
    const state = stateWith({ easyOnlyAfter: MON });
    const result = applyCheckIn(state, makeLog({ date: '2026-12-09', type: 'cross', pain: 'none' }));
    expect(result.state.easyOnlyAfter).toBe(MON);
  });

  it('does not count a skipped session as pain-free', () => {
    const state = stateWith({ crossTrainingSince: '2026-12-01' });
    const result = applyCheckIn(state, makeLog({ date: MON, type: 'cross', status: 'skipped' }));
    expect(result.state.crossTrainingSince).toBe('2026-12-01');
  });
});

describe('applyCheckIn: easy speed suggestion', () => {
  const easy = (date: string, avgHr: number, speedKmh = 7): Log =>
    makeLog({ date, type: 'easy', avgHr, speedKmh, effort: 4 });

  it('suggests +0.5 km/h when easy HR at the same speed drops 5+ bpm over the last 3 runs', () => {
    const history = [easy('2026-12-02', 148), easy('2026-12-04', 145)];
    const result = applyCheckIn(stateWith(), easy(MON, 143), history);
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatch(/7\.5 km\/h/);
  });

  it('makes no suggestion when the drop is under 5 bpm', () => {
    const history = [easy('2026-12-02', 147), easy('2026-12-04', 145)];
    expect(applyCheckIn(stateWith(), easy(MON, 143), history).suggestions).toEqual([]);
  });

  it('makes no suggestion when the runs were at different speeds', () => {
    const history = [easy('2026-12-02', 150, 6.8), easy('2026-12-04', 145)];
    expect(applyCheckIn(stateWith(), easy(MON, 143), history).suggestions).toEqual([]);
  });

  it('makes no suggestion with fewer than 3 runs', () => {
    expect(applyCheckIn(stateWith(), easy(MON, 140), [easy('2026-12-04', 150)]).suggestions).toEqual([]);
  });
});
