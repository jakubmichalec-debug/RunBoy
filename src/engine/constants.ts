import type { RunningType } from './types';

export const RUNNING_TYPES: readonly RunningType[] = ['intervals', 'easy', 'long', 'recovery'];

// Interval session structure (Session types table)
export const WARMUP_SEC = 10 * 60;
export const WARMUP_KMH = 7;
export const STRIDE_COUNT = 4;
export const STRIDE_SEC = 20;
export const STRIDE_WALK_SEC = 40;
export const WALK_KMH = 6;
export const REP_RECOVERY_KMH = 7;
export const COOLDOWN_SEC = 5 * 60;
export const COOLDOWN_KMH = 6.5;

// Continuous runs
export const DEFAULT_EASY_SPEED_KMH = 7;
export const DEFAULT_INCLINE_PCT = 1;
export const RECOVERY_RUN_KMH = 6.5;
export const RECOVERY_RUN_MIN = 20;
export const EASY_MIN_MIN = 20;
export const EASY_MAX_MIN = 40;
export const LONG_MAX_MIN = 75;
export const LONG_FLOOR_MIN = 20;
export const INJURY_LONG_CAP_MIN = 45;
export const DAY_AFTER_INTERVALS_CUT_MIN = 5;

// Progression
export const VOLUME_STEP_MIN = 5;
export const LONG_RUN_EASY_EFFORT = 5;
export const LONG_RUNS_BEFORE_EASY_GROWS = 2;
export const WEEKLY_INCREASE = 0.1;
export const DELOAD_EVERY_WEEKS = 4;
export const DELOAD_FACTOR = 0.75;
export const DELOAD_FLOOR_MIN = 15;
export const REDUCED_LOAD_FACTOR = 0.8;
export const FREEZE_DAYS = 7;
export const MILD_PAIN_WINDOW_DAYS = 7;
export const MIN_RUNS_PER_WEEK = 2;

// Interval ladder rules
export const UP_EFFORT_MAX = 8;
export const SAME_EFFORT = 9;
export const MAX_EFFORT = 10;
export const TENS_BEFORE_DROP = 2;
export const TOP_LEVEL_SPEED_STEP_KMH = 0.5;
export const TOP_LEVEL_DROP_TO = 4;

// Easy speed suggestion
export const EASY_HR_DROP_BPM = 5;
export const EASY_HR_RUNS = 3;
export const EASY_SPEED_STEP_KMH = 0.5;

// Gaps without running
export const SHORT_GAP_DAYS = 5;
export const LONG_GAP_DAYS = 14;
export const RESTART_EASY_MIN = 30;

// Hard rules
export const MIN_DAYS_INTERVALS_TO_LONG = 2; // 48 h

export const PHYSIO_NOTE =
  'See a doctor or physio if the pain is a specific spot on the bone, hurts when pressed, or hurts when walking.';
