/**
 * replanRestOfWeek: applies changed Settings to the days still ahead in a week.
 * Sessions already run, skipped, moved or in the past stay as they are; the
 * remaining days are laid out again from the new settings. Volume does not grow
 * again (the week's growth is already in the state), the week's cap and deload
 * still apply, and a new session that would break a hard rule is left out with a note.
 */
import { MIN_RUNS_PER_WEEK } from './constants';
import { addDays, formatDay } from './dates';
import { clampLevel } from './ladder';
import { applyDeload, draftWeek, effectiveRunsPerWeek, fitToCap, toSession, type Draft, type DraftReasons } from './plan';
import { checkHardRules, isActive, validateSettings } from './rules';
import { runningMinutes } from './sessions';
import type { PlannedSession, PlanWeekResult, ProgressionState, SessionType, Settings, WeekPlan } from './types';

const WEEK_LAST_DAY = 6;
const REPLAN_NOTE_PREFIX = 'Re-planned from';
const CAP_WHY = 'to keep this week within its';

/** Sessions the user (or a skip) put on a day stay there; older data has only the reason. */
const isMoved = (s: PlannedSession): boolean => s.movedFrom !== undefined || (s.reason?.startsWith('Moved from') ?? false);

const byDate = (a: PlannedSession, b: PlannedSession): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** The type a session stands for in the template (a swapped session keeps its original slot). */
const slotType = (s: PlannedSession): SessionType => s.replaces ?? s.type;

const NAMES: Record<string, string> = { intervals: 'Intervals', long: 'Long run', easy: 'Easy run' };

function uniqueId(taken: ReadonlySet<string>, base: string): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** The reasons shown on the old sessions (or the latest interval change), so re-placed sessions keep explaining themselves. */
function reasonsFrom(sessions: readonly PlannedSession[], state: ProgressionState): DraftReasons {
  const reasonOf = (type: SessionType) => sessions.find((s) => s.type === type && s.reason)?.reason;
  return { intervals: state.intervalReason ?? reasonOf('intervals'), long: reasonOf('long'), easy: reasonOf('easy') };
}

/** New drafts for the open days: one intervals and one long run unless the week already used them, easy runs by priority. */
function openDrafts(drafts: readonly Draft[], kept: readonly PlannedSession[], from: string, runs: number): Draft[] {
  const used = kept.filter((s) => s.status !== 'moved');
  const takenDates = new Set(kept.filter(isActive).map((s) => s.date));
  const isOpen = (d: Draft) => d.date >= from && !takenDates.has(d.date);
  const hasUsed = (type: SessionType) => used.some((s) => slotType(s) === type);

  const fixed = drafts.filter((d) => d.type !== 'easy' && isOpen(d) && !hasUsed(d.type));
  const easySlots = Math.max(0, runs - 2 - used.filter((s) => slotType(s) === 'easy').length);
  const easy = drafts
    .filter((d) => d.type === 'easy' && isOpen(d))
    .sort((a, b) => a.priority - b.priority)
    .slice(0, easySlots);
  return [...fixed, ...easy];
}

/**
 * Re-plans the days of `week` from `today` on with new settings and state. Returns
 * the week to store and the state (the 10% rule's reference follows the new total).
 */
export function replanRestOfWeek(
  week: WeekPlan,
  settings: Settings,
  state: ProgressionState,
  today: string,
): PlanWeekResult {
  const settingsErrors = validateSettings(settings);
  if (settingsErrors.length > 0) throw new Error(`Cannot plan with these settings: ${settingsErrors.join(' ')}`);
  if (today > addDays(week.weekStart, WEEK_LAST_DAY)) return { week, state };

  const from = today < week.weekStart ? week.weekStart : today;
  const kept = week.sessions.filter((s) => s.status !== 'planned' || s.date < from || isMoved(s));
  const runs = Math.max(MIN_RUNS_PER_WEEK, effectiveRunsPerWeek(settings, week.weekStart) - (week.reducedLoad ? 1 : 0));
  const level = week.deload ? clampLevel(state.intervalLevel - 1) : state.intervalLevel;

  let drafts = draftWeek(settings, state, week.weekStart, runs, level, reasonsFrom(week.sessions, state));
  if (week.deload) drafts = applyDeload(drafts);
  // Notes from an earlier re-plan are rebuilt, not repeated.
  const notes = week.notes.filter(
    (n) => !n.startsWith(REPLAN_NOTE_PREFIX) && !n.includes('not planned') && !n.includes(CAP_WHY),
  );
  let open = openDrafts(drafts, kept, from, runs);
  if (week.capMin !== undefined) {
    const budget = week.capMin - runningMinutes(kept.filter(isActive));
    open = fitToCap(open, { min: budget, why: `${CAP_WHY} ${Math.round(week.capMin)} min cap` }, notes);
  }

  // Intervals first, then the long run, then easy runs: each is added only if the hard rules still hold.
  const order: Record<string, number> = { intervals: 0, long: 1, easy: 2 };
  const sessions = [...open]
    .sort((a, b) => (order[a.type] ?? 3) - (order[b.type] ?? 3) || a.priority - b.priority)
    .reduce<PlannedSession[]>((plan, draft) => {
      const taken = new Set(plan.map((s) => s.id));
      const session = { ...toSession(draft, state, settings), id: uniqueId(taken, `${draft.date}-${draft.type}`) };
      // Only a rule this session would break counts, not one the kept days already break.
      const before = new Set(checkHardRules(plan));
      const violation = checkHardRules([...plan, session]).find((v) => !before.has(v));
      if (violation === undefined) return [...plan, session];
      notes.push(`${NAMES[draft.type] ?? 'Session'} not planned on ${formatDay(draft.date)}: ${violation}`);
      return plan;
    }, kept)
    .sort(byDate);

  notes.push(`${REPLAN_NOTE_PREFIX} ${formatDay(from)} with your new settings.`);
  const plannedMin = runningMinutes(sessions);
  return {
    week: { ...week, sessions, plannedMin, notes },
    state: week.deload ? state : { ...state, baselineWeekMin: plannedMin },
  };
}
