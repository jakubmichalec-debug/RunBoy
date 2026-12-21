/** Loads the snapshot from IndexedDB and exposes the actions the screens use. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CheckInResult, PlannedSession, Settings } from '../engine';
import { exportBackup, restoreBackup, type Backup } from '../app/backup';
import { buildLog, type CheckInForm } from '../app/checkInForm';
import { RunBoyDb } from '../app/db';
import { loadSnapshot, moveSessionTo, recordCheckIn, saveSettings, skipSession, type Snapshot } from '../app/store';
import { currentDate } from '../app/views';
import { DB_NAME } from './storageNames';

export type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** `warning` is set when a later reload failed: the last good snapshot stays on screen. */
  | { status: 'ready'; snap: Snapshot; warning?: string };

export interface RunBoyActions {
  checkIn: (shown: PlannedSession, form: CheckInForm) => Promise<CheckInResult>;
  skip: (session: PlannedSession) => Promise<string>;
  move: (session: PlannedSession, date: string) => Promise<string>;
  saveSettings: (settings: Settings, intervalSpeedKmh: number) => Promise<string>;
  exportBackup: () => Promise<Backup>;
  /** Replaces everything on this phone with the backup. */
  importBackup: (backup: Backup) => Promise<void>;
  reload: () => Promise<void>;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

const today = (): string => currentDate(window.location.search);

/** One database connection for the lifetime of the page. */
const db = new RunBoyDb(DB_NAME);

export function useRunBoy(): { load: LoadState; actions: RunBoyActions } {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });

  const reload = useCallback(async () => {
    try {
      setLoad({ status: 'ready', snap: await loadSnapshot(db, today()) });
    } catch (error) {
      const message = `Could not open your training data. ${errorMessage(error)}`;
      setLoad((prev) => (prev.status === 'ready' ? { ...prev, warning: message } : { status: 'error', message }));
    }
  }, []);

  useEffect(() => {
    void reload();
    // Ask the browser to keep the data even when the phone is low on space.
    void navigator.storage?.persist?.().catch(() => false);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  const actions = useMemo<RunBoyActions>(
    () => ({
      reload,
      checkIn: async (shown, form) => {
        const result = await recordCheckIn(db, shown, buildLog(shown, form, newId()));
        await reload();
        return result;
      },
      skip: async (session) => {
        const { message } = await skipSession(db, session.id, session.date, today(), newId());
        await reload();
        return message;
      },
      move: async (session, date) => {
        const message = await moveSessionTo(db, session.id, session.date, date, today());
        await reload();
        return message;
      },
      saveSettings: async (settings, intervalSpeedKmh) => {
        const message = await saveSettings(db, settings, intervalSpeedKmh, today());
        await reload();
        return message;
      },
      exportBackup: () => exportBackup(db, today()),
      importBackup: async (backup) => {
        await restoreBackup(db, backup);
        await reload();
      },
    }),
    [reload],
  );

  return { load, actions };
}
