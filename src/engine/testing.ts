/** Test helpers shared by the engine's test files. Not used by the app. */
import { SEED_SETTINGS, SEED_STATE } from './seed';
import type { Log, PlannedSession, ProgressionState, SessionType, Settings } from './types';

export const MON = '2026-12-07';

export function settingsWith(overrides: Partial<Settings> = {}): Settings {
  return { ...SEED_SETTINGS, ...overrides };
}

export function stateWith(overrides: Partial<ProgressionState> = {}): ProgressionState {
  return { ...SEED_STATE, ...overrides };
}

type LogInput = Partial<Log> & { date: string; type: SessionType };

export function makeLog(input: LogInput): Log {
  return {
    id: `log-${input.date}-${input.type}`,
    sessionId: `${input.date}-${input.type}`,
    status: 'done',
    completedSec: 30 * 60,
    pain: 'none',
    ...input,
  };
}

export function byType(sessions: readonly PlannedSession[], type: SessionType): PlannedSession[] {
  return sessions.filter((s) => s.type === type);
}

export function onDate(sessions: readonly PlannedSession[], date: string): PlannedSession | undefined {
  return sessions.find((s) => s.date === date && (s.status === 'planned' || s.status === 'done'));
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
