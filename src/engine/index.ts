/** Public API of the training engine: pure functions, no UI or storage. */
export * from './types';
export { adjustWeek } from './adjust';
export { applyCheckIn } from './checkIn';
export { addDays, daysBetween, formatDay, isValidDate, startOfWeek, toLocalDate, weekdayIndex } from './dates';
export { describeLevel, LADDER } from './ladder';
export { daysWithoutRunning, effectiveRunsPerWeek, planWeek } from './plan';
export { canMove, moveSession, reschedule } from './reschedule';
export { replanRestOfWeek } from './replan';
export { checkHardRules, validateSettings } from './rules';
export { PHYSIO_NOTE } from './constants';
export { SEED_SETTINGS, SEED_STATE } from './seed';
export { blocksMinutes, buildSession, runningMinutes } from './sessions';
