/** Turns the check-in sheet's answers into a validated engine Log. */
import type { Block, Log, Pain, PainLocation, PlannedSession } from '../engine';
import { repCount, totalSec } from './views';

export interface CheckInForm {
  status: 'done' | 'partial';
  effort: number;
  pain: Pain;
  painLocation?: PainLocation;
  /** Partial continuous run: minutes done. */
  minutesDone?: number;
  /** Partial interval session: reps finished. */
  repsDone?: number;
  avgHr?: number;
  maxHr?: number;
  /** Actual treadmill speed, if it differed from the plan. */
  speedKmh?: number;
  note?: string;
}

const HR_MIN = 40;
const HR_MAX = 230;
const SPEED_MIN = 1;
const SPEED_MAX = 25;
const NOTE_MAX = 500;

const hasReps = (session: PlannedSession): boolean => repCount(session.blocks) > 0;

/**
 * Time done in a partial interval session: warm-up, strides, the reps finished and the
 * jogs between them. Stopping early means no cool-down and no jog after the last rep.
 */
export function intervalCompletedSec(blocks: readonly Block[], repsDone: number): number {
  let reps = 0;
  let sec = 0;
  for (const b of blocks) {
    if (b.label === 'rep') {
      if (reps === repsDone) break;
      reps += 1;
      sec += b.durationSec;
    } else if (b.label === 'recovery') {
      if (reps < repsDone) sec += b.durationSec;
    } else if (b.label !== 'cooldown') {
      sec += b.durationSec;
    }
  }
  return sec;
}

const outside = (value: number | undefined, min: number, max: number): boolean =>
  value !== undefined && (!Number.isFinite(value) || value < min || value > max);

/** Problems with the answers, in words for the sheet. Empty when the check-in can be saved. */
export function validateCheckIn(form: CheckInForm, session: PlannedSession): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(form.effort) || form.effort < 1 || form.effort > 10) errors.push('Effort must be 1 to 10.');
  if (form.pain !== 'none' && !form.painLocation) errors.push('Pick where it hurts.');
  if (form.status === 'partial') {
    if (hasReps(session)) {
      const max = repCount(session.blocks);
      if (form.repsDone === undefined || !Number.isInteger(form.repsDone) || form.repsDone < 0 || form.repsDone >= max) {
        errors.push(`Reps done must be 0 to ${max - 1} (all ${max} is a full session).`);
      }
    } else {
      const max = Math.floor(totalSec(session.blocks) / 60);
      if (form.minutesDone === undefined || outside(form.minutesDone, 1, max)) {
        errors.push(`Minutes done must be 1 to ${max}.`);
      }
    }
  }
  if (outside(form.avgHr, HR_MIN, HR_MAX) || outside(form.maxHr, HR_MIN, HR_MAX)) {
    errors.push(`Heart rate must be ${HR_MIN} to ${HR_MAX} bpm.`);
  }
  if (form.avgHr !== undefined && form.maxHr !== undefined && form.avgHr > form.maxHr) {
    errors.push('Average heart rate cannot be above max heart rate.');
  }
  if (outside(form.speedKmh, SPEED_MIN, SPEED_MAX)) errors.push(`Speed must be ${SPEED_MIN} to ${SPEED_MAX} km/h.`);
  if (form.note !== undefined && form.note.length > NOTE_MAX) errors.push(`Keep the note under ${NOTE_MAX} characters.`);
  return errors;
}

function completedSec(form: CheckInForm, session: PlannedSession): number {
  if (form.status === 'done') return totalSec(session.blocks);
  if (hasReps(session)) return intervalCompletedSec(session.blocks, form.repsDone ?? 0);
  return Math.round((form.minutesDone ?? 0) * 60);
}

/** The steady speed of a continuous run, used when no other speed is entered. */
function plannedSteadySpeed(session: PlannedSession): number | undefined {
  if (session.type !== 'easy' && session.type !== 'long' && session.type !== 'recovery') return undefined;
  const steady = session.blocks.find((b) => b.label === 'steady');
  return steady?.speedKmh;
}

/** Builds the Log for a valid form. Throws with the first problem if the form is not valid. */
export function buildLog(session: PlannedSession, form: CheckInForm, id: string): Log {
  const errors = validateCheckIn(form, session);
  if (errors[0] !== undefined) throw new Error(errors[0]);
  const speedKmh = form.speedKmh ?? plannedSteadySpeed(session);
  const note = form.note?.trim();
  return {
    id,
    sessionId: session.id,
    date: session.date,
    type: session.type,
    status: form.status,
    completedSec: completedSec(form, session),
    effort: form.effort,
    pain: form.pain,
    ...(form.pain !== 'none' && form.painLocation ? { painLocation: form.painLocation } : {}),
    ...(form.status === 'partial' && hasReps(session) ? { repsDone: form.repsDone } : {}),
    ...(session.intervalLevel !== undefined ? { intervalLevel: session.intervalLevel } : {}),
    ...(form.avgHr !== undefined ? { avgHr: form.avgHr } : {}),
    ...(form.maxHr !== undefined ? { maxHr: form.maxHr } : {}),
    ...(speedKmh !== undefined ? { speedKmh } : {}),
    ...(note ? { note } : {}),
  };
}
