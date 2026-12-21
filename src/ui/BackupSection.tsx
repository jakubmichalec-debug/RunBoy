/** Backup: save everything as a JSON file, or replace everything with one (after a confirm step). */
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { formatDay } from '../engine';
import {
  backupFileName,
  BackupError,
  MAX_BACKUP_BYTES,
  parseBackup,
  summarizeBackup,
  type Backup,
  type BackupSummary,
} from '../app/backup';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { errorMessage, type RunBoyActions } from './useRunBoy';

const isTouchPhone = (): boolean => window.matchMedia?.('(pointer: coarse)').matches ?? false;

const toFile = (data: Backup, today: string): File =>
  new File([JSON.stringify(data, null, 2)], backupFileName(today), { type: 'application/json' });

/** On a phone the share sheet ("Save to Files"); elsewhere, or if sharing is refused, a normal download. */
async function deliver(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (isTouchPhone() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'RunBoy backup' });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) throw e;
    }
  }
  return download(file);
}

function download(file: File): 'downloaded' {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  // Let the download start before the address is released.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

function RestoreSheet({ summary, onRestore, onClose }: { summary: BackupSummary; onRestore: () => Promise<void>; onClose: () => void }) {
  const [isRestoring, setIsRestoring] = useState(false);
  const [error, setError] = useState<string>();
  const range =
    summary.firstWeek && summary.lastWeek
      ? summary.firstWeek === summary.lastWeek
        ? `the week of ${formatDay(summary.firstWeek)}`
        : `weeks from ${formatDay(summary.firstWeek)} to ${formatDay(summary.lastWeek)}`
      : 'no planned weeks';
  const restore = async () => {
    setIsRestoring(true);
    try {
      await onRestore();
    } catch (e) {
      setError(errorMessage(e));
      setIsRestoring(false);
    }
  };
  return (
    <Sheet title="Replace everything with this backup?" onClose={onClose} isDismissible={!isRestoring}>
      <p className="text-lg">
        Backup from {formatDay(summary.exportedOn)}: {summary.checkIns} check-in{summary.checkIns === 1 ? '' : 's'}, {range}.
      </p>
      <p className="mt-2 text-lg text-muted">
        Your plan, settings and check-ins on this phone are replaced by the backup. This can't be undone, so save a backup
        first if you may want the current data.
      </p>
      {error && <p role="alert" className="mt-3 text-lg font-semibold text-alarm">{error}</p>}
      <div className="mt-5 grid gap-3">
        <Button variant="danger" size="lg" onClick={() => void restore()} disabled={isRestoring}>
          {isRestoring ? 'Restoring…' : 'Replace with backup'}
        </Button>
        <Button onClick={onClose} disabled={isRestoring}>Cancel</Button>
      </div>
    </Sheet>
  );
}

export function BackupSection({ today, dataStamp, actions, onNotice, onRestored }: {
  today: string;
  /** Changes whenever the stored data does, so the prepared file is never stale. */
  dataStamp: unknown;
  actions: RunBoyActions;
  onNotice: (message: string) => void;
  onRestored: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup>();
  const [isExporting, setIsExporting] = useState(false);
  /** The file to share, 'failed' if preparing it failed (the tap then tries again), undefined while preparing. */
  const [prepared, setPrepared] = useState<File | 'failed'>();

  useEffect(() => {
    // Safari only opens the share sheet straight after a tap, so the file is ready before it.
    // If preparing fails, the tap exports again and reports the error then.
    let isLive = true;
    actions.exportBackup().then(
      (data) => isLive && setPrepared(toFile(data, today)),
      () => isLive && setPrepared('failed'),
    );
    return () => {
      isLive = false;
    };
  }, [actions, today, dataStamp]);

  const save = async () => {
    setIsExporting(true);
    try {
      const file = prepared instanceof File ? prepared : toFile(await actions.exportBackup(), today);
      const result = await deliver(file);
      if (result === 'downloaded') onNotice(`Saved ${file.name} to your downloads.`);
      if (result === 'shared') onNotice('Backup saved.');
    } catch (e) {
      onNotice(`Could not save the backup. ${errorMessage(e)}`);
    } finally {
      setIsExporting(false);
    }
  };

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same file can be picked again
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new BackupError('This file is too big to be a RunBoy backup.');
      setPending(parseBackup(await file.text()));
    } catch (e) {
      onNotice(e instanceof BackupError ? e.message : `Could not read that file. ${errorMessage(e)}`);
    }
  };

  return (
    <section className="grid gap-4 rounded-3xl bg-panel p-5" aria-label="Backup">
      <h2 className="font-display text-3xl font-semibold">Backup</h2>
      <p className="text-lg text-muted">
        Your data lives only on this phone. Save a backup file now and then, and keep it in Files or iCloud Drive.
      </p>
      {/* Waits for the prepared file: Safari only opens the share sheet straight from a tap. */}
      <Button variant="primary" size="lg" onClick={() => void save()} disabled={isExporting || prepared === undefined}>
        {isExporting || prepared === undefined ? 'Preparing…' : 'Save a backup'}
      </Button>
      <Button onClick={() => fileInput.current?.click()}>Restore from a backup</Button>
      <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={(e) => void pick(e)} />
      {pending && (
        <RestoreSheet
          summary={summarizeBackup(pending)}
          onClose={() => setPending(undefined)}
          onRestore={async () => {
            await actions.importBackup(pending);
            setPending(undefined);
            onRestored();
            onNotice('Backup restored.');
          }}
        />
      )}
    </section>
  );
}
