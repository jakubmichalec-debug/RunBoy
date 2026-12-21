import { SEED_SETTINGS, SEED_STATE } from '../engine';
import { easyDaysUsed, formFromSettings, roleOf, setDayRole, settingsFromForm, type SettingsForm } from './settingsForm';

const TUE = '2026-12-08';
const base = (): SettingsForm => formFromSettings(SEED_SETTINGS, SEED_STATE, TUE);
const ok = (form: SettingsForm) => {
  const result = settingsFromForm(form, SEED_SETTINGS, TUE);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
};

describe('settings form', () => {
  it('starts from the stored settings and this week\'s runs', () => {
    const form = base();
    expect(form).toMatchObject({ runsPerWeek: 4, intervalsDay: 0, longDay: 6, easyDays: [2, 4, 1], intervalSpeedKmh: '11' });
    expect(formFromSettings(SEED_SETTINGS, SEED_STATE, '2026-12-15').runsPerWeek).toBe(5);
    expect([0, 1, 2, 3].map((d) => roleOf(form, d))).toEqual(['intervals', 'easy', 'easy', 'rest']);
  });

  it('saves unchanged settings as they were, keeping the planned change to 5 runs', () => {
    const result = ok(base());
    expect(result.settings).toEqual({ ...SEED_SETTINGS, preferredDays: { ...SEED_SETTINGS.preferredDays, rest: [3, 5] } });
    expect(result.intervalSpeedKmh).toBe(11);
  });

  it('a new runs-per-week number replaces the planned change', () => {
    const result = ok({ ...base(), runsPerWeek: 3 });
    expect(result.settings.runsPerWeek).toBe(3);
    expect(result.settings.runsPerWeekFrom).toBeUndefined();
  });

  it('moves intervals and the long run, swapping them when one takes the other\'s day', () => {
    const moved = setDayRole(base(), 3, 'intervals');
    expect([moved.intervalsDay, roleOf(moved, 0)]).toEqual([3, 'rest']);
    const swapped = setDayRole(base(), 6, 'intervals');
    expect([swapped.intervalsDay, swapped.longDay]).toEqual([6, 0]);
    const longSwap = setDayRole(base(), 0, 'long');
    expect([longSwap.intervalsDay, longSwap.longDay]).toEqual([6, 0]);
    expect(setDayRole(base(), 2, 'long').easyDays).toEqual([4, 1]);
  });

  it('adds easy days at the end of the priority list and removes rest days', () => {
    expect(setDayRole(base(), 5, 'easy').easyDays).toEqual([2, 4, 1, 5]);
    expect(setDayRole(base(), 4, 'rest').easyDays).toEqual([2, 1]);
    expect(easyDaysUsed(base())).toEqual([2, 4]);
    expect(easyDaysUsed(base(), 5)).toEqual([2, 4, 1]);
  });

  it('keeps intervals and the long run on a day until another day takes them', () => {
    expect(setDayRole(base(), 0, 'rest')).toEqual(base());
    expect(setDayRole(base(), 6, 'easy')).toEqual(base());
  });

  it('accepts a comma as the decimal point', () => {
    expect(ok({ ...base(), easySpeedKmh: '7,3' }).settings.easySpeedKmh).toBe(7.3);
  });

  it.each([
    [{ maxHr: '' }, 'maxHr', 'Enter max HR.'],
    [{ maxHr: '300' }, 'maxHr', 'Max HR must be between 120 and 230.'],
    [{ maxHr: '190.5' }, 'maxHr', 'Max HR must be a whole number.'],
    [{ easyHrCap: '199', maxHr: '190' }, 'easyHrCap', 'The easy HR cap must be below max HR.'],
    [{ easySpeedKmh: 'fast' }, 'easySpeedKmh', 'Enter easy speed.'],
    [{ intervalSpeedKmh: '7' }, 'intervalSpeedKmh', 'Interval speed must be faster than easy speed.'],
    [{ inclinePct: '20' }, 'inclinePct', 'Incline must be between 0 and 15.'],
  ])('explains %o next to the field', (change, field, message) => {
    const result = settingsFromForm({ ...base(), ...change }, SEED_SETTINGS, TUE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[field as keyof typeof result.errors]).toBe(message);
  });

  it('explains day choices that break the rules', () => {
    const tooClose = setDayRole(base(), 1, 'long');
    const result = settingsFromForm(tooClose, SEED_SETTINGS, TUE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.days).toBe('Intervals and the long run need 48 h between them.');

    const fewEasy = settingsFromForm({ ...base(), runsPerWeek: 5, easyDays: [2] }, SEED_SETTINGS, TUE);
    expect(fewEasy.ok).toBe(false);
    if (!fewEasy.ok) expect(fewEasy.errors.days).toBe('5 runs a week need 3 easy days.');
  });
});
