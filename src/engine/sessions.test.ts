import { SEED_SETTINGS, SEED_STATE } from './seed';
import { blocksMinutes, buildSession, runningMinutes } from './sessions';
import { stateWith } from './testing';
import type { PlannedSession } from './types';

const options = { settings: SEED_SETTINGS };

describe('buildSession', () => {
  it('builds the seed interval session: L2 at 11 km/h with warm-up, strides and cool-down', () => {
    const blocks = buildSession('intervals', SEED_STATE, options);

    expect(blocks[0]).toEqual({ label: 'warmup', durationSec: 600, speedKmh: 7, inclinePct: 1 });
    const strides = blocks.filter((b) => b.label === 'stride');
    expect(strides).toHaveLength(4);
    expect(strides.every((b) => b.durationSec === 20 && b.speedKmh === 11)).toBe(true);
    const walks = blocks.filter((b) => b.label === 'walk');
    expect(walks).toHaveLength(4);
    expect(walks.every((b) => b.durationSec === 40 && b.speedKmh === 6)).toBe(true);
    const reps = blocks.filter((b) => b.label === 'rep');
    expect(reps).toHaveLength(5);
    expect(reps.every((b) => b.durationSec === 90 && b.speedKmh === 11)).toBe(true);
    const recoveries = blocks.filter((b) => b.label === 'recovery');
    expect(recoveries).toHaveLength(4);
    expect(recoveries.every((b) => b.durationSec === 90 && b.speedKmh === 7)).toBe(true);
    expect(blocks.at(-1)).toEqual({ label: 'cooldown', durationSec: 300, speedKmh: 6.5, inclinePct: 1 });
    expect(blocksMinutes(blocks)).toBe(32.5);
  });

  it('uses the level and speed it is given', () => {
    const blocks = buildSession('intervals', stateWith({ intervalLevel: 7, intervalSpeedKmh: 11.5 }), options);

    const reps = blocks.filter((b) => b.label === 'rep');
    expect(reps).toHaveLength(4);
    expect(reps.every((b) => b.durationSec === 240 && b.speedKmh === 11.5)).toBe(true);
    expect(blocks.filter((b) => b.label === 'recovery').every((b) => b.durationSec === 180)).toBe(true);
  });

  it('rejects a level outside L1–L7', () => {
    expect(() => buildSession('intervals', SEED_STATE, { level: 8 })).toThrow(/level/);
  });

  it('builds easy, long and recovery runs as one steady block', () => {
    expect(buildSession('easy', SEED_STATE, options)).toEqual([
      { label: 'steady', durationSec: 1800, speedKmh: 7, inclinePct: 1 },
    ]);
    expect(buildSession('long', SEED_STATE, options)[0]?.durationSec).toBe(45 * 60);
    expect(buildSession('easy', SEED_STATE, { ...options, durationMin: 25 })[0]?.durationSec).toBe(25 * 60);
    expect(buildSession('recovery', SEED_STATE, options)).toEqual([
      { label: 'steady', durationSec: 1200, speedKmh: 6.5, inclinePct: 1 },
    ]);
  });

  it('builds cross-training with the interval reps and no treadmill speed', () => {
    const reps = buildSession('cross', SEED_STATE, options).filter((b) => b.label === 'rep');
    expect(reps).toHaveLength(5);
    expect(reps.every((b) => b.speedKmh === 0 && b.inclinePct === 0)).toBe(true);

    const steady = buildSession('cross', SEED_STATE, { crossStyle: 'steady', durationMin: 30 });
    expect(steady).toEqual([{ label: 'steady', durationSec: 1800, speedKmh: 0, inclinePct: 0 }]);
  });

  it('builds nothing for a rest day', () => {
    expect(buildSession('rest', SEED_STATE)).toEqual([]);
  });
});

describe('runningMinutes', () => {
  it('counts planned and finished running sessions only', () => {
    const session = (over: Partial<PlannedSession>): PlannedSession => ({
      id: 'x',
      date: '2026-12-07',
      type: 'easy',
      status: 'planned',
      blocks: buildSession('easy', SEED_STATE, options),
      ...over,
    });
    const total = runningMinutes([
      session({ type: 'intervals', blocks: buildSession('intervals', SEED_STATE, options), status: 'done' }),
      session({}),
      session({ status: 'skipped' }),
      session({ status: 'moved' }),
      session({ type: 'cross', blocks: buildSession('cross', SEED_STATE, options) }),
    ]);
    expect(total).toBe(62.5);
  });
});
