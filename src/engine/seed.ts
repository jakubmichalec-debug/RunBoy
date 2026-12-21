/** First-launch values from the "Starting point" section of SPEC.md. All editable in Settings. */
import type { ProgressionState, Settings } from './types';

export const SEED_SETTINGS: Settings = {
  runsPerWeek: 4,
  runsPerWeekFrom: { date: '2026-12-14', runsPerWeek: 5 },
  preferredDays: {
    intervals: [0], // Mon
    easy: [2, 4, 1], // Wed, Fri, then Tue (4 runs drop Tue; 3 runs drop Tue and Fri)
    long: [6], // Sun
    recovery: [],
    cross: [],
    rest: [3, 5], // Thu, Sat
  },
  maxHr: 197, // estimate (~195–200), not measured
  easySpeedKmh: 7,
  easyHrCap: 150,
  defaultInclinePct: 1,
  injuryFlag: true,
};

export const SEED_STATE: ProgressionState = {
  intervalLevel: 2, // L2 (5 × 1:30), repeated before it advances
  intervalSpeedKmh: 11,
  longRunMin: 45,
  easyRunMin: 30,
  weekIndex: 0,
  consecutiveTens: 0,
  longRunGrowthStreak: 0,
};
