/**
 * JSON backup: export all four stores, and import them back on this or another phone.
 * An imported file is untrusted: every field is checked and only known fields are kept,
 * so a bad or edited file is refused with a message instead of breaking the plan.
 */
import {
  isValidDate,
  startOfWeek,
  validateSettings,
  type Block,
  type Log,
  type PlannedSession,
  type ProgressionState,
  type Settings,
  type WeekPlan,
} from '../engine';
import { SINGLETON_ID, type RunBoyDb } from './db';

export const BACKUP_FORMAT = 'runboy-backup';
export const BACKUP_VERSION = 1;
/** Years of data are well under this; anything bigger is not a RunBoy backup. */
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  /** Local YYYY-MM-DD. */
  exportedOn: string;
  settings: Settings;
  state: ProgressionState;
  logs: Log[];
  weeks: WeekPlan[];
}

export class BackupError extends Error {}

// ---- A small parser kit: each parser returns a clean value or throws with the field's path.

type Parser<T> = (value: unknown, path: string) => T;

const fail = (path: string, what: string): never => {
  throw new BackupError(`This file is not a valid RunBoy backup (${path} ${what}).`);
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const str: Parser<string> = (v, path) => (typeof v === 'string' && v.length <= 2000 ? v : fail(path, 'should be text'));
const bool: Parser<boolean> = (v, path) => (typeof v === 'boolean' ? v : fail(path, 'should be true or false'));
const date: Parser<string> = (v, path) => (typeof v === 'string' && isValidDate(v) ? v : fail(path, 'should be a date'));

const num =
  (min: number, max: number, isInteger = false): Parser<number> =>
  (v, path) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!isInteger || Number.isInteger(v))
      ? v
      : fail(path, `should be a number from ${min} to ${max}`);

const oneOf =
  <T extends string | number>(...options: readonly T[]): Parser<T> =>
  (v, path) =>
    options.includes(v as T) ? (v as T) : fail(path, `should be one of ${options.join(', ')}`);

const arrayOf =
  <T>(item: Parser<T>, max = 100_000): Parser<T[]> =>
  (v, path) =>
    Array.isArray(v) && v.length <= max ? v.map((x, i) => item(x, `${path}[${i}]`)) : fail(path, 'should be a list');

type Shape<T> = { [K in keyof T]-?: Parser<T[K]> };

/** Optional fields: missing (or null) stays missing. */
const opt =
  <T>(parser: Parser<T>): Parser<T | undefined> =>
  (v, path) =>
    v === undefined || v === null ? undefined : parser(v, path);

/** Builds a new object with only the shape's keys; optional fields that are missing are left out. */
const object =
  <T>(shape: Shape<T>): Parser<T> =>
  (v, path) => {
    if (!isRecord(v)) return fail(path, 'should be an object');
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(shape) as (keyof T & string)[]) {
      const parsed = shape[key](v[key], `${path}.${key}`);
      if (parsed !== undefined) result[key] = parsed;
    }
    return result as T;
  };

// ---- The data model.

const SESSION_TYPES = ['intervals', 'easy', 'long', 'recovery', 'cross', 'rest'] as const;
const sessionType = oneOf(...SESSION_TYPES);
const weekday = num(0, 6, true);
const speed = num(1, 30);

const block: Parser<Block> = object<Block>({
  label: oneOf('warmup', 'stride', 'rep', 'recovery', 'steady', 'cooldown', 'walk'),
  durationSec: num(1, 6 * 3600),
  speedKmh: speed,
  inclinePct: num(0, 30),
});

const session: Parser<PlannedSession> = object<PlannedSession>({
  id: str,
  date,
  type: sessionType,
  blocks: arrayOf(block, 200),
  intervalLevel: opt(num(1, 7, true)),
  reason: opt(str),
  status: oneOf('planned', 'done', 'partial', 'skipped', 'moved'),
  replaces: opt(sessionType),
  movedFrom: opt(date),
});

const week: Parser<WeekPlan> = (v, path) => {
  const parsed = object<WeekPlan>({
    weekStart: date,
    weekIndex: num(0, 100_000, true),
    deload: bool,
    reducedLoad: bool,
    plannedMin: num(0, 100_000),
    capMin: opt(num(0, 100_000)),
    sessions: arrayOf(session, 50),
    notes: arrayOf(str, 50),
  })(v, path);
  if (startOfWeek(parsed.weekStart) !== parsed.weekStart) return fail(`${path}.weekStart`, 'should be a Monday');
  parsed.sessions.forEach((s, i) => {
    if (startOfWeek(s.date) !== parsed.weekStart) fail(`${path}.sessions[${i}].date`, 'should be in its week');
    if (s.type !== 'rest' && s.blocks.length === 0) fail(`${path}.sessions[${i}].blocks`, 'should not be empty');
  });
  return parsed;
};

const log: Parser<Log> = object<Log>({
  id: str,
  sessionId: str,
  date,
  type: sessionType,
  status: oneOf('done', 'partial', 'skipped'),
  completedSec: num(0, 24 * 3600),
  repsDone: opt(num(0, 100, true)),
  intervalLevel: opt(num(1, 7, true)),
  effort: opt(num(1, 10, true)),
  pain: oneOf('none', 'mild', 'sharp'),
  painLocation: opt(oneOf('shins', 'knee', 'other')),
  avgHr: opt(num(30, 250)),
  maxHr: opt(num(30, 250)),
  speedKmh: opt(speed),
  note: opt(str),
});

const settings: Parser<Settings> = (v, path) => {
  const parsed = object<Settings>({
    runsPerWeek: oneOf(3, 4, 5),
    runsPerWeekFrom: opt(object({ date, runsPerWeek: oneOf(3, 4, 5) })),
    preferredDays: object<Settings['preferredDays']>({
      intervals: arrayOf(weekday, 7),
      easy: arrayOf(weekday, 7),
      long: arrayOf(weekday, 7),
      recovery: arrayOf(weekday, 7),
      cross: arrayOf(weekday, 7),
      rest: arrayOf(weekday, 7),
    }),
    maxHr: num(100, 250),
    easySpeedKmh: speed,
    easyHrCap: num(80, 250),
    defaultInclinePct: num(0, 30),
    injuryFlag: bool,
  })(v, path);
  const problems = validateSettings(parsed);
  return problems.length === 0 ? parsed : fail(path, `breaks a rule: ${problems[0]}`);
};

const state: Parser<ProgressionState> = object<ProgressionState>({
  intervalLevel: num(1, 7, true),
  intervalSpeedKmh: speed,
  longRunMin: num(1, 600),
  easyRunMin: num(1, 600),
  weekIndex: num(0, 100_000, true),
  volumeFrozenUntil: opt(date),
  consecutiveTens: num(0, 100, true),
  longRunGrowthStreak: num(0, 100, true),
  baselineWeekMin: opt(num(0, 100_000)),
  easyOnlyAfter: opt(date),
  crossTrainingSince: opt(date),
  reducedLoadSince: opt(date),
  timeOffHandledAfter: opt(date),
  intervalReason: opt(str),
});

const backup: Parser<Backup> = object<Backup>({
  format: oneOf(BACKUP_FORMAT),
  version: oneOf(BACKUP_VERSION),
  exportedOn: date,
  settings,
  state,
  logs: arrayOf(log),
  weeks: arrayOf(week, 5000),
});

const uniqueBy = <T>(items: readonly T[], key: (item: T) => string, what: string): void => {
  if (new Set(items.map(key)).size !== items.length) throw new BackupError(`This backup has the same ${what} twice.`);
};

/** Reads a backup file's text. Throws a BackupError with a readable message if it is not a valid backup. */
export function parseBackup(text: string): Backup {
  if (text.length > MAX_BACKUP_BYTES) throw new BackupError('This file is too big to be a RunBoy backup.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not JSON. Pick the .json file RunBoy exported.');
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) {
    throw new BackupError('This file is not a RunBoy backup. Pick the .json file RunBoy exported.');
  }
  if (raw.version !== BACKUP_VERSION) {
    throw new BackupError('This backup comes from a different version of RunBoy and cannot be read here.');
  }
  const parsed = backup(raw, 'backup');
  uniqueBy(parsed.logs, (l) => l.id, 'check-in');
  uniqueBy(parsed.weeks, (w) => w.weekStart, 'week');
  uniqueBy(parsed.weeks.flatMap((w) => w.sessions), (s) => s.id, 'session');
  return parsed;
}

export async function exportBackup(db: RunBoyDb, today: string): Promise<Backup> {
  return db.transaction('r', [db.settings, db.state, db.logs, db.weeks], async () => {
    const settingsRow = await db.settings.get(SINGLETON_ID);
    const stateRow = await db.state.get(SINGLETON_ID);
    if (!settingsRow || !stateRow) throw new Error('There is nothing to back up yet.');
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedOn: today,
      settings: settingsRow.value,
      state: stateRow.value,
      logs: await db.logs.orderBy('date').toArray(),
      weeks: await db.weeks.orderBy('weekStart').toArray(),
    };
  });
}

/** Replaces everything on this phone with the backup, in one transaction: all or nothing. */
export async function restoreBackup(db: RunBoyDb, data: Backup): Promise<void> {
  await db.transaction('rw', [db.settings, db.state, db.logs, db.weeks], async () => {
    await Promise.all([db.settings.clear(), db.state.clear(), db.logs.clear(), db.weeks.clear()]);
    await db.settings.put({ id: SINGLETON_ID, value: data.settings });
    await db.state.put({ id: SINGLETON_ID, value: data.state });
    await db.logs.bulkPut(data.logs);
    await db.weeks.bulkPut(data.weeks);
  });
}

export const backupFileName = (today: string): string => `runboy-backup-${today}.json`;

export interface BackupSummary {
  exportedOn: string;
  checkIns: number;
  weeks: number;
  firstWeek?: string;
  lastWeek?: string;
}

export function summarizeBackup(data: Backup): BackupSummary {
  const starts = data.weeks.map((w) => w.weekStart).sort();
  return {
    exportedOn: data.exportedOn,
    checkIns: data.logs.filter((l) => l.status !== 'skipped').length,
    weeks: data.weeks.length,
    firstWeek: starts[0],
    lastWeek: starts.at(-1),
  };
}
