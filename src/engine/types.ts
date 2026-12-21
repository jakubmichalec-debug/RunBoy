/**
 * Engine types. The shapes follow the "Data model" section of SPEC.md; fields
 * marked "added" are extra state the engine needs to apply the spec's rules.
 */

export type SessionType = 'intervals' | 'easy' | 'long' | 'recovery' | 'cross' | 'rest';

/** Session types that count as running (and toward weekly running time). */
export type RunningType = 'intervals' | 'easy' | 'long' | 'recovery';

export type RunsPerWeek = 3 | 4 | 5;

export type BlockLabel = 'warmup' | 'stride' | 'rep' | 'recovery' | 'steady' | 'cooldown' | 'walk';

export interface Block {
  label: BlockLabel;
  durationSec: number;
  speedKmh: number;
  inclinePct: number;
}

export type SessionStatus = 'planned' | 'done' | 'partial' | 'skipped' | 'moved';

export interface PlannedSession {
  id: string;
  date: string; // local YYYY-MM-DD
  type: SessionType;
  blocks: Block[];
  intervalLevel?: number; // L1–L7
  reason?: string; // why it changed
  status: SessionStatus;
  /** added: the type this session had before the engine swapped it (cross-training, easy-only). */
  replaces?: SessionType;
  /** added: the date a session was moved from by hand or by a skip. Re-planning keeps it where it was put. */
  movedFrom?: string;
}

export type Pain = 'none' | 'mild' | 'sharp';
export type PainLocation = 'shins' | 'knee' | 'other';

export interface Log {
  id: string;
  sessionId: string;
  date: string;
  type: SessionType;
  status: 'done' | 'partial' | 'skipped';
  completedSec: number;
  repsDone?: number;
  /** added: the interval level actually run (lower than the current level in a deload week). */
  intervalLevel?: number;
  effort?: number; // 1–10
  pain: Pain;
  painLocation?: PainLocation;
  avgHr?: number;
  maxHr?: number;
  /** added: actual treadmill speed of a continuous run (needed for the easy-speed suggestion). */
  speedKmh?: number;
  note?: string;
}

export interface Settings {
  runsPerWeek: RunsPerWeek;
  /** added: a planned change of runs per week, e.g. 5 runs from 14 Dec. */
  runsPerWeekFrom?: { date: string; runsPerWeek: RunsPerWeek };
  /** 0 = Mon. For `easy`, the order is the priority: fewer runs drop days from the end. */
  preferredDays: Record<SessionType, number[]>;
  maxHr: number;
  easySpeedKmh: number;
  easyHrCap: number;
  defaultInclinePct: number;
  /** added: injury flag (manual toggle). While on, no session gets longer and the long run stays at 45 min or less. */
  injuryFlag: boolean;
}

export interface ProgressionState {
  intervalLevel: number; // 1–7
  intervalSpeedKmh: number;
  longRunMin: number;
  easyRunMin: number;
  weekIndex: number; // number of weeks planned so far; every 4th is a deload
  volumeFrozenUntil?: string; // first date on which volume may rise again
  consecutiveTens: number;
  /** added: long-run increases in a row (easy runs grow after two). */
  longRunGrowthStreak: number;
  /** added: planned running minutes of the last non-deload week (the 10% rule's reference). */
  baselineWeekMin?: number;
  /** added: date of a mild-pain check-in; the next run after it is easy only. */
  easyOnlyAfter?: string;
  /** added: date of a sharp-pain check-in; cross-training replaces running until a pain-free check-in. */
  crossTrainingSince?: string;
  /** added: date of the second mild-pain check-in within 7 days; reduced load until a pain-free check-in. */
  reducedLoadSince?: string;
  /** added: date of the last run before a 14+ day break already handled (so one break is cut only once). */
  timeOffHandledAfter?: string;
  /** added: reason for the latest interval level or speed change, shown on the next interval session. */
  intervalReason?: string;
}

export interface WeekPlan {
  weekStart: string; // Monday
  weekIndex: number;
  deload: boolean;
  /** true when this week was planned with the two-mild-pain reduction already applied. */
  reducedLoad: boolean;
  plannedMin: number;
  capMin?: number;
  sessions: PlannedSession[];
  notes: string[];
}

export interface PlanWeekResult {
  week: WeekPlan;
  /** The progression state to store once this week is saved. */
  state: ProgressionState;
}

export interface CheckInResult {
  state: ProgressionState;
  /** One line per automatic change, shown after saving the check-in. */
  changes: string[];
  /** Optional advice the user can accept in Settings (e.g. raise easy speed). */
  suggestions: string[];
  /** Safety notes (e.g. see a doctor or physio). */
  alerts: string[];
}

export type MoveCheck = { ok: true } | { ok: false; reason: string };
