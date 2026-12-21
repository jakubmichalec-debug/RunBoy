import 'fake-indexeddb/auto';
import type { Log, PlannedSession } from '../engine';
import { BackupError, backupFileName, exportBackup, MAX_BACKUP_BYTES, parseBackup, restoreBackup, summarizeBackup } from './backup';
import { RunBoyDb } from './db';
import { loadSnapshot, recordCheckIn } from './store';

const TUE = '2026-12-08';
let counter = 0;
const dbs: RunBoyDb[] = [];
const freshDb = () => {
  counter += 1;
  const db = new RunBoyDb(`runboy-backup-test-${counter}`);
  dbs.push(db);
  return db;
};
afterEach(async () => {
  await Promise.all(dbs.splice(0).map((db) => db.delete()));
});

const doneLog = (s: PlannedSession, effort: number): Log => ({
  id: `log-${s.id}`,
  sessionId: s.id,
  date: s.date,
  type: s.type,
  status: 'done',
  completedSec: 1800,
  effort,
  pain: 'none',
  ...(s.intervalLevel ? { intervalLevel: s.intervalLevel } : {}),
});

async function phoneWithACheckIn() {
  const db = freshDb();
  const snap = await loadSnapshot(db, TUE);
  const intervals = snap.sessions.find((s) => s.type === 'intervals');
  if (!intervals) throw new Error('no intervals');
  await recordCheckIn(db, intervals, doneLog(intervals, 8));
  return db;
}

describe('backup', () => {
  it('restores the same plan on a fresh install (acceptance criterion)', async () => {
    const phone = await phoneWithACheckIn();
    const before = await loadSnapshot(phone, TUE);
    const text = JSON.stringify(await exportBackup(phone, TUE));

    const fresh = freshDb();
    await restoreBackup(fresh, parseBackup(text));
    const after = await loadSnapshot(fresh, TUE);

    expect(after.sessions).toEqual(before.sessions);
    expect(after.state).toEqual(before.state);
    expect(after.logs).toEqual(before.logs);
    expect(after.settings).toEqual(before.settings);
  });

  it('replaces what was on the phone instead of mixing the two', async () => {
    const phone = await phoneWithACheckIn();
    const empty = freshDb();
    await loadSnapshot(empty, '2026-12-15'); // a different week, no check-ins
    await restoreBackup(empty, parseBackup(JSON.stringify(await exportBackup(phone, TUE))));
    expect((await empty.weeks.toArray()).map((w) => w.weekStart)).toEqual(['2026-12-07']);
    expect(await empty.logs.count()).toBe(1);
  });

  it('summarizes a backup and names the file by local date', async () => {
    const data = await exportBackup(await phoneWithACheckIn(), TUE);
    expect(summarizeBackup(data)).toEqual({ exportedOn: TUE, checkIns: 1, weeks: 1, firstWeek: '2026-12-07', lastWeek: '2026-12-07' });
    expect(backupFileName(TUE)).toBe('runboy-backup-2026-12-08.json');
  });

  it('refuses to export before anything is stored', async () => {
    await expect(exportBackup(freshDb(), TUE)).rejects.toThrow('nothing to back up');
  });
});

describe('parseBackup', () => {
  const validText = async () => JSON.stringify(await exportBackup(await phoneWithACheckIn(), TUE));
  const edit = async (change: (b: Record<string, any>) => void) => {
    const raw = JSON.parse(await validText());
    change(raw);
    return JSON.stringify(raw);
  };

  it('keeps only known fields', async () => {
    const text = await edit((b) => {
      b.extra = 'x';
      b.settings.colour = 'red';
      b.logs[0].__proto__polluted = true;
    });
    const parsed = parseBackup(text) as unknown as Record<string, any>;
    expect(parsed.extra).toBeUndefined();
    expect(parsed.settings.colour).toBeUndefined();
    expect(parsed.logs[0].__proto__polluted).toBeUndefined();
  });

  it.each([
    ['not JSON', () => Promise.resolve('{oops'), /not JSON/],
    ['another file', () => Promise.resolve('{"name":"x"}'), /not a RunBoy backup/],
    ['another version', () => edit((b) => (b.version = 2)), /different version/],
    ['a bad date', () => edit((b) => (b.logs[0].date = '2026-13-40')), /logs\[0\]\.date should be a date/],
    ['a week not starting Monday', () => edit((b) => (b.weeks[0].weekStart = '2026-12-08')), /should be a Monday/],
    ['an unknown pain', () => edit((b) => (b.logs[0].pain = 'ouch')), /pain should be one of/],
    ['a negative time', () => edit((b) => (b.logs[0].completedSec = -5)), /completedSec/],
    ['settings that break a rule', () => edit((b) => (b.settings.preferredDays.long = [1])), /48 h/],
    ['a duplicate check-in', () => edit((b) => b.logs.push(b.logs[0])), /same check-in twice/],
    ['a duplicate week', () => edit((b) => b.weeks.push(b.weeks[0])), /same week twice/],
    ['a session outside its week', () => edit((b) => (b.weeks[0].sessions[0].date = '2026-12-20')), /should be in its week/],
    ['a run with no blocks', () => edit((b) => (b.weeks[0].sessions[0].blocks = [])), /blocks should not be empty/],
    ['a session id used twice', () => edit((b) => b.weeks[0].sessions.push(b.weeks[0].sessions[1])), /same session twice/],
    ['a missing state', () => edit((b) => delete b.state), /backup\.state should be an object/],
    ['a level out of range', () => edit((b) => (b.state.intervalLevel = 9)), /intervalLevel should be a number from 1 to 7/],
    ['a list where text belongs', () => edit((b) => (b.weeks[0].notes = 'x')), /notes should be a list/],
    ['true or false', () => edit((b) => (b.settings.injuryFlag = 'yes')), /injuryFlag should be true or false/],
    ['text', () => edit((b) => (b.logs[0].id = 5)), /id should be text/],
    ['an object', () => edit((b) => (b.logs[0] = 'x')), /logs\[0\] should be an object/],
  ])('refuses %s with a readable message', async (_name, makeText, message) => {
    const text = await makeText();
    expect(() => parseBackup(text)).toThrow(BackupError);
    expect(() => parseBackup(text)).toThrow(message);
  });

  it('refuses a file that is far too big', () => {
    expect(() => parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow(/too big/);
  });
});
