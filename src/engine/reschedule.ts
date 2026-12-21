/** Skips and moves within one week (SPEC.md "Skipping and rescheduling"). Never stacks sessions. */
import { addDays, formatDay, isValidDate, startOfWeek } from './dates';
import { checkHardRules, isActive } from './rules';
import type { MoveCheck, PlannedSession } from './types';

const WEEK_LAST_DAY = 6;

const byDate = (a: PlannedSession, b: PlannedSession): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const no = (reason: string): MoveCheck => ({ ok: false, reason });

const DESCRIPTIONS: Record<PlannedSession['type'], string> = {
  intervals: 'the interval session',
  easy: 'an easy run',
  long: 'the long run',
  recovery: 'a recovery run',
  cross: 'cross-training',
  rest: 'a rest day',
};

const DROP_REASONS: Partial<Record<PlannedSession['type'], string>> = {
  intervals: 'Skipped. No day left this week keeps 48 h from the long run, so the intervals are dropped this week.',
  long: 'Skipped. No day left this week is 48 h after intervals, so the long run is dropped this week.',
};

function uniqueId(plan: readonly PlannedSession[], base: string): string {
  const taken = new Set(plan.map((s) => s.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Puts a skipped intervals or long run on `date`, replacing a planned easy run there. Undefined if a rule breaks. */
function tryMoveTo(plan: readonly PlannedSession[], skipped: PlannedSession, date: string): PlannedSession[] | undefined {
  const occupant = plan.find((s) => isActive(s) && s.date === date);
  const replaceable = occupant?.status === 'planned' && (occupant.type === 'easy' || occupant.type === 'recovery');
  if (occupant && !replaceable) return undefined;

  const moved: PlannedSession = {
    ...skipped,
    id: uniqueId(plan, `${date}-${skipped.type}`),
    date,
    status: 'planned',
    movedFrom: skipped.date,
    reason: `Moved from ${formatDay(skipped.date)} (skipped)${occupant ? `; replaces ${formatDay(date)}'s easy run` : ''}.`,
  };
  const next = [
    ...plan.map((s): PlannedSession => {
      if (s.id === skipped.id) return { ...s, status: 'moved' };
      if (s === occupant) return { ...s, status: 'skipped', reason: `Replaced by ${skipped.type} moved from ${formatDay(skipped.date)}.` };
      return s;
    }),
    moved,
  ].sort(byDate);
  return checkHardRules(next).length === 0 ? next : undefined;
}

/**
 * Handles a skipped session. Intervals move to the next day that keeps the 48 h
 * rule (replacing an easy run there) or are dropped; a long run moves to the next
 * day 48 h after intervals or is dropped; anything else is dropped. Returns a new plan.
 */
export function reschedule(plan: readonly PlannedSession[], skippedId: string, today: string): PlannedSession[] {
  const skipped = plan.find((s) => s.id === skippedId);
  if (!skipped) throw new Error(`Session ${skippedId} is not in this week's plan`);
  if (skipped.status !== 'planned') throw new Error(`Only a planned session can be skipped (this one is ${skipped.status})`);

  const marked = plan.map((s): PlannedSession => (s.id === skippedId ? { ...s, status: 'skipped' } : s));
  const dropReason = DROP_REASONS[skipped.type];
  if (dropReason === undefined) {
    return marked.map((s) => (s.id === skippedId ? { ...s, reason: 'Skipped; it is not made up.' } : s));
  }

  const weekEnd = addDays(startOfWeek(skipped.date), WEEK_LAST_DAY);
  for (let date = addDays(skipped.date > today ? skipped.date : today, 1); date <= weekEnd; date = addDays(date, 1)) {
    const moved = tryMoveTo(plan, skipped, date);
    if (moved) return moved;
  }
  return marked.map((s) => (s.id === skippedId ? { ...s, reason: dropReason } : s));
}

function withMove(plan: readonly PlannedSession[], sessionId: string, date: string): PlannedSession[] {
  return plan
    .map((s): PlannedSession => (s.id === sessionId ? { ...s, date, movedFrom: s.date, reason: `Moved from ${formatDay(s.date)}.` } : s))
    .sort(byDate);
}

/** Whether a planned session can move to `date` (same week, free day, hard rules hold); with the reason if not. */
export function canMove(plan: readonly PlannedSession[], sessionId: string, date: string, today?: string): MoveCheck {
  const session = plan.find((s) => s.id === sessionId);
  if (!session) return no("That session is not in this week's plan.");
  if (session.status !== 'planned') return no('Only sessions that are still planned can be moved.');
  if (!isValidDate(date) || startOfWeek(date) !== startOfWeek(session.date)) {
    return no('Sessions can only move within their own week.');
  }
  if (today !== undefined && date < today) return no(`${formatDay(date)} has already passed.`);
  if (date === session.date) return no(`It is already on ${formatDay(date)}.`);

  const occupant = plan.find((s) => s.id !== sessionId && isActive(s) && s.date === date);
  if (occupant) return no(`${formatDay(date)} already has ${DESCRIPTIONS[occupant.type]}.`);

  const violations = checkHardRules(withMove(plan, sessionId, date));
  return violations[0] !== undefined ? no(violations[0]) : { ok: true };
}

/** Moves a planned session (also "Do it today"). Throws with the reason when the move is not allowed. */
export function moveSession(plan: readonly PlannedSession[], sessionId: string, date: string, today?: string): PlannedSession[] {
  const check = canMove(plan, sessionId, date, today);
  if (!check.ok) throw new Error(check.reason);
  return withMove(plan, sessionId, date);
}
