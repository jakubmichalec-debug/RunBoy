/**
 * adjustWeek: the day-to-day layer on top of a stored week. It derives what the
 * Today and Week screens show from the stored week plus the current state and logs,
 * so calling it again never stacks changes. Only planned sessions from today on change.
 */
import { REDUCED_LOAD_FACTOR, RESTART_EASY_MIN, SHORT_GAP_DAYS } from './constants';
import { formatDay, weekdayIndex } from './dates';
import { clampLevel } from './ladder';
import { daysWithoutRunning } from './plan';
import { blocksMinutes, buildSession, isRunning } from './sessions';
import type { Log, PlannedSession, ProgressionState, SessionType, Settings, WeekPlan } from './types';

const LOW_PRIORITY = 99;
const REDUCED_REASON = 'two mild-pain check-ins within 7 days';

const SESSION_NAMES: Record<SessionType, string> = {
  intervals: 'intervals',
  easy: 'an easy run',
  long: 'the long run',
  recovery: 'a recovery run',
  cross: 'cross-training',
  rest: 'rest',
};

interface Context {
  week: WeekPlan;
  settings: Settings;
  state: ProgressionState;
  logs: readonly Log[];
  today: string;
}

const isUpcoming = (s: PlannedSession, today: string): boolean => s.status === 'planned' && s.date >= today;

function withoutLevel(session: PlannedSession): PlannedSession {
  const { intervalLevel: _dropped, ...rest } = session;
  return rest;
}

function easyInstead(session: PlannedSession, minutes: number, reason: string, ctx: Context): PlannedSession {
  return {
    ...withoutLevel(session),
    type: 'easy',
    blocks: buildSession('easy', ctx.state, { durationMin: minutes, settings: ctx.settings }),
    reason,
    ...(session.type !== 'easy' ? { replaces: session.type } : {}),
  };
}

function crossInstead(session: PlannedSession, since: string, ctx: Context): PlannedSession {
  const blocks =
    session.type === 'intervals'
      ? buildSession('cross', ctx.state, { level: session.intervalLevel ?? ctx.state.intervalLevel })
      : buildSession('cross', ctx.state, { crossStyle: 'steady', durationMin: blocksMinutes(session.blocks) });
  return {
    ...session,
    type: 'cross',
    blocks,
    replaces: session.type,
    reason: `Cross-training (bike or rower) instead of running after sharp pain on ${formatDay(since)}.`,
  };
}

/** Rebuilds an upcoming interval session when a later check-in changed the level or speed. */
function refreshIntervals(session: PlannedSession, ctx: Context): PlannedSession {
  const level = clampLevel(ctx.state.intervalLevel - (ctx.week.deload ? 1 : 0));
  const repSpeed = session.blocks.find((b) => b.label === 'rep')?.speedKmh;
  if (session.intervalLevel === level && repSpeed === ctx.state.intervalSpeedKmh) return session;
  const reason = ctx.state.intervalReason ?? session.reason;
  return {
    ...session,
    intervalLevel: level,
    blocks: buildSession('intervals', ctx.state, { level, settings: ctx.settings }),
    ...(reason ? { reason } : {}),
  };
}

function shorten(session: PlannedSession, factor: number, ctx: Context): PlannedSession {
  const minutes = Math.floor(blocksMinutes(session.blocks) * factor);
  return {
    ...session,
    blocks: buildSession(session.type, ctx.state, { durationMin: minutes, settings: ctx.settings }),
    reason: `20% shorter: ${REDUCED_REASON}.`,
  };
}

/** The easy run to drop mid-week after two mild pains: lowest preferred-day priority, then latest. */
function easyRunToDrop(ctx: Context, since: string): string | undefined {
  const priorityOf = (s: PlannedSession): number => {
    const index = ctx.settings.preferredDays.easy.indexOf(weekdayIndex(s.date));
    return index === -1 ? LOW_PRIORITY : index;
  };
  return ctx.week.sessions
    .filter((s) => isUpcoming(s, ctx.today) && s.type === 'easy' && s.date > since)
    .sort((a, b) => priorityOf(a) - priorityOf(b) || (a.date < b.date ? -1 : 1))
    .at(-1)?.id;
}

/**
 * First-session rules: restart easy after 5+ days off, or easy only after mild pain.
 * The replacement is never longer than what was planned, and takes the 20% cut when load is reduced.
 */
function firstRunRule(session: PlannedSession, ctx: Context, factor: number): PlannedSession | undefined {
  const planned = blocksMinutes(session.blocks);
  const size = (target: number): number => Math.floor(Math.min(planned, target) * factor);

  const gap = daysWithoutRunning(ctx.logs, session.date);
  if (gap !== undefined && gap >= SHORT_GAP_DAYS) {
    const minutes = size(RESTART_EASY_MIN);
    return easyInstead(session, minutes, `Easy ${minutes} min to restart after ${gap} days without running.`, ctx);
  }
  const painDate = ctx.state.easyOnlyAfter;
  if (painDate !== undefined && session.date > painDate && (session.type === 'intervals' || session.type === 'long')) {
    const reason = `Easy run instead of ${SESSION_NAMES[session.type]} after mild pain on ${formatDay(painDate)}.`;
    return easyInstead(session, size(ctx.state.easyRunMin), reason, ctx);
  }
  return undefined;
}

/**
 * Returns the sessions to show for `week` today: cross-training after sharp pain,
 * easy-only after mild pain, a gentle restart after time off, the mid-week cut after
 * two mild pains, and interval sessions refreshed to the current level.
 */
export function adjustWeek(
  week: WeekPlan,
  settings: Settings,
  state: ProgressionState,
  logs: readonly Log[],
  today: string,
): PlannedSession[] {
  const ctx: Context = { week, settings, state, logs, today };
  const reducedSince = !week.reducedLoad ? state.reducedLoadSince : undefined;
  const crossSince = state.crossTrainingSince;
  const droppedId = reducedSince !== undefined && crossSince === undefined ? easyRunToDrop(ctx, reducedSince) : undefined;
  const firstRunId = [...week.sessions]
    .filter((s) => isUpcoming(s, today) && isRunning(s.type) && s.id !== droppedId)
    .sort((a, b) => (a.date < b.date ? -1 : 1))[0]?.id;

  return week.sessions.map((session) => {
    if (!isUpcoming(session, today)) return session;
    if (session.id === droppedId) {
      return { ...session, status: 'skipped', reason: `Dropped: ${REDUCED_REASON}.` };
    }
    if (crossSince !== undefined && isRunning(session.type)) return crossInstead(session, crossSince, ctx);
    const reduce = reducedSince !== undefined && session.date > reducedSince;
    if (session.id === firstRunId) {
      const changed = firstRunRule(session, ctx, reduce ? REDUCED_LOAD_FACTOR : 1);
      if (changed) return changed;
    }
    if (reduce && (session.type === 'easy' || session.type === 'long')) {
      return shorten(session, REDUCED_LOAD_FACTOR, ctx);
    }
    return session.type === 'intervals' ? refreshIntervals(session, ctx) : session;
  });
}
