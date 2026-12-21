/**
 * IndexedDB storage (Dexie). Four stores, as in SPEC.md's data model:
 * settings and progression state (one row each), logs, and the planned weeks.
 */
import Dexie, { type Table } from 'dexie';
import type { Log, ProgressionState, Settings, WeekPlan } from '../engine';

export const SINGLETON_ID = 'current';

export interface Singleton<T> {
  id: typeof SINGLETON_ID;
  value: T;
}

export class RunBoyDb extends Dexie {
  declare settings: Table<Singleton<Settings>, string>;
  declare state: Table<Singleton<ProgressionState>, string>;
  declare logs: Table<Log, string>;
  declare weeks: Table<WeekPlan, string>;

  constructor(name = 'runboy') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      state: 'id',
      logs: 'id, date, sessionId',
      weeks: 'weekStart',
    });
  }
}
