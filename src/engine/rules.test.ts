import { checkHardRules, validateSettings } from './rules';
import { SEED_SETTINGS } from './seed';
import { settingsWith } from './testing';
import type { PlannedSession, SessionType } from './types';

const session = (date: string, type: SessionType, status: PlannedSession['status'] = 'planned'): PlannedSession => ({
  id: `${date}-${type}`,
  date,
  type,
  blocks: [],
  status,
});

describe('checkHardRules', () => {
  it('accepts the default week', () => {
    const week = [
      session('2026-12-07', 'intervals'),
      session('2026-12-08', 'easy'),
      session('2026-12-09', 'easy'),
      session('2026-12-11', 'easy'),
      session('2026-12-13', 'long'),
    ];
    expect(checkHardRules(week)).toEqual([]);
  });

  it('allows only one interval session a week', () => {
    const week = [session('2026-12-07', 'intervals'), session('2026-12-10', 'intervals')];
    expect(checkHardRules(week)).toEqual([expect.stringMatching(/one interval session/)]);
  });

  it('needs 48 h between intervals and the long run in either direction', () => {
    expect(checkHardRules([session('2026-12-12', 'intervals'), session('2026-12-13', 'long')])).toHaveLength(1);
    expect(checkHardRules([session('2026-12-10', 'long'), session('2026-12-11', 'intervals')])).toHaveLength(1);
    expect(checkHardRules([session('2026-12-11', 'intervals'), session('2026-12-13', 'long')])).toEqual([]);
  });

  it('never allows two sessions on one day', () => {
    const week = [session('2026-12-08', 'easy'), session('2026-12-08', 'recovery')];
    expect(checkHardRules(week)).toEqual([expect.stringMatching(/Two sessions on Tue 8 Dec/)]);
  });

  it('needs at least one rest day a week', () => {
    const week = ['07', '08', '09', '10', '11', '12', '13'].map((d) => session(`2026-12-${d}`, 'easy'));
    expect(checkHardRules(week)).toEqual([expect.stringMatching(/rest day/)]);
  });

  it('needs two rest days in a week with four or fewer runs', () => {
    const week = ['07', '08', '09', '10', '11', '12'].map((d) => session(`2026-12-${d}`, 'easy'));
    const fourRuns = week.map((s, i) => (i < 2 ? { ...s, status: 'skipped' as const } : s));
    expect(checkHardRules(fourRuns)).toEqual([]);
  });

  it('ignores skipped and moved sessions', () => {
    const week = [session('2026-12-07', 'intervals', 'moved'), session('2026-12-08', 'intervals')];
    expect(checkHardRules(week)).toEqual([]);
  });
});

describe('validateSettings', () => {
  it('accepts the seed settings', () => {
    expect(validateSettings(SEED_SETTINGS)).toEqual([]);
  });

  it('rejects intervals and the long run less than 48 h apart', () => {
    const settings = settingsWith({ preferredDays: { ...SEED_SETTINGS.preferredDays, long: [1] } });
    expect(validateSettings(settings).join(' ')).toMatch(/48 h/);
  });

  it('rejects easy days that clash with intervals or the long run', () => {
    const settings = settingsWith({ preferredDays: { ...SEED_SETTINGS.preferredDays, easy: [0, 2, 4] } });
    expect(validateSettings(settings).join(' ')).toMatch(/easy/i);
  });

  it('needs enough easy days for the number of runs', () => {
    const settings = settingsWith({ preferredDays: { ...SEED_SETTINGS.preferredDays, easy: [2] } });
    expect(validateSettings(settings).join(' ')).toMatch(/3 easy days/);
  });

  it('rejects out-of-range numbers', () => {
    const settings = settingsWith({ maxHr: 300, easySpeedKmh: 0, defaultInclinePct: -1 });
    expect(validateSettings(settings)).toHaveLength(3);
  });
});
