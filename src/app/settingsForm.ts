/** The Settings form: what it shows, how a day changes role, and turning it back into Settings. */
import {
  effectiveRunsPerWeek,
  startOfWeek,
  validateSettings,
  type ProgressionState,
  type RunsPerWeek,
  type Settings,
} from '../engine';

export type DayRole = 'intervals' | 'long' | 'easy' | 'rest';

export interface SettingsForm {
  runsPerWeek: RunsPerWeek;
  intervalsDay: number;
  longDay: number;
  /** In priority order: with fewer runs, days drop off the end. */
  easyDays: number[];
  // Number fields keep what was typed until saving.
  maxHr: string;
  easyHrCap: string;
  easySpeedKmh: string;
  intervalSpeedKmh: string;
  inclinePct: string;
  injuryFlag: boolean;
}

export type SettingsField = 'maxHr' | 'easyHrCap' | 'easySpeedKmh' | 'intervalSpeedKmh' | 'inclinePct' | 'days';

export type SettingsResult =
  | { ok: true; settings: Settings; intervalSpeedKmh: number }
  | { ok: false; errors: Partial<Record<SettingsField, string>> };

const DEFAULT_INTERVALS_DAY = 0;
const DEFAULT_LONG_DAY = 6;

export function formFromSettings(settings: Settings, state: ProgressionState, today: string): SettingsForm {
  return {
    runsPerWeek: effectiveRunsPerWeek(settings, startOfWeek(today)),
    intervalsDay: settings.preferredDays.intervals[0] ?? DEFAULT_INTERVALS_DAY,
    longDay: settings.preferredDays.long[0] ?? DEFAULT_LONG_DAY,
    easyDays: [...settings.preferredDays.easy],
    maxHr: String(settings.maxHr),
    easyHrCap: String(settings.easyHrCap),
    easySpeedKmh: String(settings.easySpeedKmh),
    intervalSpeedKmh: String(state.intervalSpeedKmh),
    inclinePct: String(settings.defaultInclinePct),
    injuryFlag: settings.injuryFlag,
  };
}

export function roleOf(form: SettingsForm, day: number): DayRole {
  if (day === form.intervalsDay) return 'intervals';
  if (day === form.longDay) return 'long';
  return form.easyDays.includes(day) ? 'easy' : 'rest';
}

/**
 * Gives `day` a new role. Intervals and the long run have one day each, so the day
 * they leave becomes a rest day. A new easy day goes to the end of the priority list.
 */
export function setDayRole(form: SettingsForm, day: number, role: DayRole): SettingsForm {
  const easyDays = form.easyDays.filter((d) => d !== day);
  if (role === 'easy') return { ...form, easyDays: [...easyDays, day], ...clearFixed(form, day) };
  if (role === 'rest') return { ...form, easyDays, ...clearFixed(form, day) };
  if (role === 'intervals') {
    return { ...form, easyDays, intervalsDay: day, ...(form.longDay === day ? { longDay: form.intervalsDay } : {}) };
  }
  return { ...form, easyDays, longDay: day, ...(form.intervalsDay === day ? { intervalsDay: form.longDay } : {}) };
}

/** Taking the intervals or long day away from a day isn't possible without another day for it: keep it. */
function clearFixed(form: SettingsForm, day: number): Partial<SettingsForm> {
  return day === form.intervalsDay || day === form.longDay ? { easyDays: form.easyDays } : {};
}

/** The easy days a week with `runs` runs uses (the rest of the list is spare). */
export function easyDaysUsed(form: SettingsForm, runs: number = form.runsPerWeek): number[] {
  return form.easyDays.filter((d) => d !== form.intervalsDay && d !== form.longDay).slice(0, Math.max(0, runs - 2));
}

function parseNumber(text: string, min: number, max: number, label: string, isInteger = false): number | string {
  const value = Number(text.trim().replace(',', '.'));
  if (text.trim() === '' || !Number.isFinite(value)) return `Enter ${label}.`;
  if (value < min || value > max) return `${label[0]?.toUpperCase()}${label.slice(1)} must be between ${min} and ${max}.`;
  if (isInteger && !Number.isInteger(value)) return `${label[0]?.toUpperCase()}${label.slice(1)} must be a whole number.`;
  return value;
}

/** Checks the form and builds the Settings to save, or says what to fix next to each field. */
export function settingsFromForm(form: SettingsForm, current: Settings, today: string): SettingsResult {
  const errors: Partial<Record<SettingsField, string>> = {};
  const read = (field: SettingsField, value: number | string): number => {
    if (typeof value === 'string') errors[field] = value;
    return typeof value === 'number' ? value : NaN;
  };
  const maxHr = read('maxHr', parseNumber(form.maxHr, 120, 230, 'max HR', true));
  const easyHrCap = read('easyHrCap', parseNumber(form.easyHrCap, 100, 200, 'the easy HR cap', true));
  const easySpeedKmh = read('easySpeedKmh', parseNumber(form.easySpeedKmh, 3, 20, 'easy speed'));
  const intervalSpeedKmh = read('intervalSpeedKmh', parseNumber(form.intervalSpeedKmh, 5, 25, 'interval speed'));
  const defaultInclinePct = read('inclinePct', parseNumber(form.inclinePct, 0, 15, 'incline'));
  if (!errors.easyHrCap && !errors.maxHr && easyHrCap >= maxHr) errors.easyHrCap = 'The easy HR cap must be below max HR.';
  if (!errors.intervalSpeedKmh && !errors.easySpeedKmh && intervalSpeedKmh <= easySpeedKmh) {
    errors.intervalSpeedKmh = 'Interval speed must be faster than easy speed.';
  }

  // Keep a scheduled change of runs per week unless the number was changed here.
  const isRunsChanged = form.runsPerWeek !== effectiveRunsPerWeek(current, startOfWeek(today));
  const { runsPerWeekFrom, ...rest } = current;
  const settings: Settings = {
    ...rest,
    ...(isRunsChanged ? { runsPerWeek: form.runsPerWeek } : runsPerWeekFrom ? { runsPerWeekFrom } : {}),
    preferredDays: {
      ...current.preferredDays,
      intervals: [form.intervalsDay],
      long: [form.longDay],
      easy: form.easyDays.filter((d) => d !== form.intervalsDay && d !== form.longDay),
      rest: [0, 1, 2, 3, 4, 5, 6].filter((d) => roleOf(form, d) === 'rest'),
    },
    maxHr,
    easyHrCap,
    easySpeedKmh,
    defaultInclinePct,
    injuryFlag: form.injuryFlag,
  };
  const dayProblem = validateSettings(settings).find((p) => /day|48 h|runs a week/i.test(p));
  if (dayProblem) errors.days = dayProblem;
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, settings, intervalSpeedKmh };
}
