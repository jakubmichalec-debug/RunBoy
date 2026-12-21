/**
 * App-level actions on top of the engine and the database. Every action runs in
 * one IndexedDB transaction, so a check-in never saves half its changes.
 */
import {
  adjustWeek,
  applyCheckIn,
  formatDay,
  moveSession,
  planWeek,
  replanRestOfWeek,
  reschedule,
  SEED_SETTINGS,
  SEED_STATE,
  startOfWeek,
  type CheckInResult,
  type Log,
  type PlannedSession,
  type ProgressionState,
  type Settings,
  type WeekPlan,
} from '../engine';
import { SINGLETON_ID, type RunBoyDb } from './db';
import { sessionName } from './views';

export interface Snapshot {
  today: string;
  settings: Settings;
  state: ProgressionState;
  logs: Log[];
  /** The week as stored (planned once per week). */
  week: WeekPlan;
  /** The week as shown: stored week plus today's adjustments (pain, breaks, current level). */
  sessions: PlannedSession[];
  /** The stored week with the runs the screens show as dropped marked skipped: what moves are checked against. */
  movable: PlannedSession[];
  /** Every stored week, oldest first (for History). */
  weeks: WeekPlan[];
}

export interface SkipResult {
  sessions: PlannedSession[];
  message: string;
}

const allTables = (db: RunBoyDb) => [db.settings, db.state, db.logs, db.weeks] as const;

async function readSettings(db: RunBoyDb): Promise<Settings> {
  const row = await db.settings.get(SINGLETON_ID);
  if (row) return row.value;
  await db.settings.put({ id: SINGLETON_ID, value: SEED_SETTINGS });
  return SEED_SETTINGS;
}

async function readState(db: RunBoyDb): Promise<ProgressionState> {
  const row = await db.state.get(SINGLETON_ID);
  if (row) return row.value;
  await db.state.put({ id: SINGLETON_ID, value: SEED_STATE });
  return SEED_STATE;
}

async function readWeek(db: RunBoyDb, date: string): Promise<WeekPlan> {
  const week = await db.weeks.get(startOfWeek(date));
  if (!week) throw new Error(`No plan is stored for the week of ${formatDay(startOfWeek(date))}.`);
  return week;
}

/**
 * The stored week with the runs adjustWeek drops (two mild pains) marked skipped, so
 * moves and skips work on the week as the user sees it. Writing it persists the drop.
 */
export function withShownDrops(stored: readonly PlannedSession[], shown: readonly PlannedSession[]): PlannedSession[] {
  const dropped = new Map(shown.filter((s) => s.status === 'skipped').map((s) => [s.id, s]));
  return stored.map((s) => {
    const drop = dropped.get(s.id);
    return drop && s.status === 'planned' ? { ...s, status: 'skipped', ...(drop.reason ? { reason: drop.reason } : {}) } : s;
  });
}

interface CurrentWeek {
  week: WeekPlan;
  shown: PlannedSession[];
  movable: PlannedSession[];
}

async function readCurrentWeek(db: RunBoyDb, date: string, today: string): Promise<CurrentWeek> {
  const settings = await readSettings(db);
  const state = await readState(db);
  const logs = await db.logs.toArray();
  const week = await readWeek(db, date);
  const shown = adjustWeek(week, settings, state, logs, today);
  return { week, shown, movable: withShownDrops(week.sessions, shown) };
}

/**
 * Loads everything the screens need. On first launch it seeds settings and state;
 * on the first open of a new week it plans that week and stores the new state.
 */
export async function loadSnapshot(db: RunBoyDb, today: string): Promise<Snapshot> {
  return db.transaction('rw', allTables(db), async () => {
    const settings = await readSettings(db);
    let state = await readState(db);
    const logs = await db.logs.orderBy('date').toArray();
    let week = await db.weeks.get(startOfWeek(today));
    if (!week) {
      const planned = planWeek(settings, state, logs, startOfWeek(today));
      week = planned.week;
      state = planned.state;
      await db.weeks.put(week);
      await db.state.put({ id: SINGLETON_ID, value: state });
    }
    const sessions = adjustWeek(week, settings, state, logs, today);
    const weeks = await db.weeks.orderBy('weekStart').toArray();
    return { today, settings, state, logs, week, sessions, movable: withShownDrops(week.sessions, sessions), weeks };
  });
}

/**
 * Saves a done or partial check-in for a session as it was shown, updates the
 * progression state and marks the session in its week. Returns what changed.
 */
export async function recordCheckIn(db: RunBoyDb, shown: PlannedSession, log: Log): Promise<CheckInResult> {
  if (log.status === 'skipped') throw new Error('Use skip for skipped sessions.');
  if (log.sessionId !== shown.id) throw new Error('The check-in does not belong to this session.');
  return db.transaction('rw', allTables(db), async () => {
    const week = await readWeek(db, shown.date);
    const stored = week.sessions.find((s) => s.id === shown.id);
    if (!stored) throw new Error('That session is no longer in the plan.');
    const history = await db.logs.toArray();
    // Guards against a second check-in from another tab or a stale sheet: it would apply the rules twice.
    if (stored.status !== 'planned' || history.some((l) => l.sessionId === shown.id && l.status !== 'skipped')) {
      throw new Error('This session already has a check-in.');
    }
    const state = await readState(db);
    const result = applyCheckIn(state, log, history);
    const sessions = week.sessions.map((s) => (s.id === shown.id ? { ...shown, status: log.status } : s));
    await db.logs.put(log);
    await db.state.put({ id: SINGLETON_ID, value: result.state });
    await db.weeks.put({ ...week, sessions });
    return result;
  });
}

function skipMessage(before: readonly PlannedSession[], after: readonly PlannedSession[], skipped: PlannedSession): string {
  const known = new Set(before.map((s) => s.id));
  const moved = after.find((s) => !known.has(s.id));
  const name = sessionName(skipped.type);
  if (moved) return `${name} moved to ${formatDay(moved.date)}.`;
  if (skipped.type === 'intervals' || skipped.type === 'long') {
    return `${name} dropped this week: no later day keeps the 48-hour rules.`;
  }
  return `${name} skipped. It is not made up.`;
}

/** Skips a planned session: intervals and the long run move if a day fits, other runs are dropped. */
export async function skipSession(db: RunBoyDb, sessionId: string, sessionDate: string, today: string, logId: string): Promise<SkipResult> {
  return db.transaction('rw', allTables(db), async () => {
    const { week, shown, movable } = await readCurrentWeek(db, sessionDate, today);
    const skipped = movable.find((s) => s.id === sessionId);
    if (!skipped) throw new Error('That session is no longer in the plan.');
    const sessions = reschedule(movable, sessionId, today);
    const log: Log = {
      id: logId,
      sessionId,
      date: skipped.date,
      // Log what the user was shown (e.g. cross-training), not the type it replaced.
      type: shown.find((s) => s.id === sessionId)?.type ?? skipped.type,
      status: 'skipped',
      completedSec: 0,
      pain: 'none',
    };
    await db.logs.put(log);
    await db.weeks.put({ ...week, sessions });
    return { sessions, message: skipMessage(movable, sessions, skipped) };
  });
}

/** Moves a planned session to another day of its week ("Do it today"). Throws with the reason if not allowed. */
export async function moveSessionTo(db: RunBoyDb, sessionId: string, sessionDate: string, date: string, today: string): Promise<string> {
  return db.transaction('rw', allTables(db), async () => {
    const { week, shown, movable } = await readCurrentWeek(db, sessionDate, today);
    const sessions = moveSession(movable, sessionId, date, today);
    await db.weeks.put({ ...week, sessions });
    const type = shown.find((s) => s.id === sessionId)?.type;
    return `${type ? sessionName(type) : 'Session'} moved to ${formatDay(date)}.`;
  });
}

/**
 * Saves new Settings and interval speed, then re-plans the rest of the current week
 * with them (done and past sessions stay). Returns a line saying what happened.
 */
export async function saveSettings(db: RunBoyDb, settings: Settings, intervalSpeedKmh: number, today: string): Promise<string> {
  return db.transaction('rw', allTables(db), async () => {
    const before = await readState(db);
    const isSpeedChanged = intervalSpeedKmh !== before.intervalSpeedKmh;
    const state: ProgressionState = isSpeedChanged
      ? { ...before, intervalSpeedKmh, intervalReason: `Interval speed set to ${intervalSpeedKmh} km/h in Settings.` }
      : before;
    await db.settings.put({ id: SINGLETON_ID, value: settings });
    const week = await db.weeks.get(startOfWeek(today));
    if (!week) {
      await db.state.put({ id: SINGLETON_ID, value: state });
      return 'Settings saved.';
    }
    const replanned = replanRestOfWeek(week, settings, state, today);
    await db.weeks.put(replanned.week);
    await db.state.put({ id: SINGLETON_ID, value: replanned.state });
    const left = replanned.week.notes.filter((n) => n.includes('not planned'));
    return left.length > 0 ? `Settings saved. ${left.join(' ')}` : 'Settings saved. The rest of this week is planned with them.';
  });
}
