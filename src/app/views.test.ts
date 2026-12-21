import { buildSession, formatDay, SEED_STATE, type Block, type Log, type PlannedSession } from '../engine';
import {
  currentDate,
  formatClock,
  formatSpeed,
  groupBlocks,
  moveOptions,
  relativeDay,
  repCount,
  todayView,
  weekTotals,
} from './views';

const session = (id: string, date: string, type: PlannedSession['type'], status: PlannedSession['status'] = 'planned'): PlannedSession => ({
  id,
  date,
  type,
  status,
  blocks: type === 'rest' ? [] : buildSession(type, SEED_STATE),
});

describe('formatting', () => {
  it('formats clock times and speeds', () => {
    expect(formatClock(90)).toBe('1:30');
    expect(formatClock(600)).toBe('10:00');
    expect(formatClock(3900)).toBe('1:05:00');
    expect(formatClock(-5)).toBe('0:00');
    expect(formatSpeed(11)).toBe('11');
    expect(formatSpeed(6.5)).toBe('6.5');
  });

  it('names relative days', () => {
    expect(relativeDay('2026-12-08', '2026-12-08', formatDay)).toBe('Today');
    expect(relativeDay('2026-12-09', '2026-12-08', formatDay)).toBe('Tomorrow');
    expect(relativeDay('2026-12-11', '2026-12-08', formatDay)).toBe('Fri 11 Dec');
  });

  it('reads a valid ?today= override and ignores an invalid one', () => {
    const now = new Date(2026, 11, 8, 9, 0);
    expect(currentDate('?today=2026-12-14', now)).toBe('2026-12-14');
    expect(currentDate('?today=2026-13-40', now)).toBe('2026-12-08');
    expect(currentDate('', now)).toBe('2026-12-08');
  });
});

describe('todayView', () => {
  const week = [
    session('a', '2026-12-07', 'intervals'),
    session('b', '2026-12-09', 'easy'),
    session('c', '2026-12-11', 'easy', 'skipped'),
    session('d', '2026-12-13', 'long'),
  ];

  it('shows today’s session, the next one and missed ones', () => {
    const view = todayView(week, '2026-12-09');
    expect(view.session?.id).toBe('b');
    expect(view.next?.id).toBe('d');
    expect(view.missed.map((s) => s.id)).toEqual(['a']);
  });

  it('shows the next session on a rest day, skipping skipped ones', () => {
    const view = todayView(week, '2026-12-10');
    expect(view.session).toBeUndefined();
    expect(view.next?.id).toBe('d');
  });

  it('still shows a session already checked in today', () => {
    const view = todayView([session('x', '2026-12-09', 'easy', 'done')], '2026-12-09');
    expect(view.session?.status).toBe('done');
    expect(view.next).toBeUndefined();
  });
});

describe('groupBlocks', () => {
  it('folds an L2 interval session into warm-up, strides, reps and cool-down', () => {
    const blocks = buildSession('intervals', SEED_STATE);
    const rows = groupBlocks(blocks);
    expect(rows.map((r) => (r.kind === 'single' ? r.block.label : `${r.count}x${r.work.label}`))).toEqual([
      'warmup',
      '4xstride',
      '5xrep',
      'cooldown',
    ]);
    const reps = rows[2];
    expect(reps?.kind === 'repeat' && reps.rest?.label).toBe('recovery');
    expect(repCount(blocks)).toBe(5);
  });

  it('keeps a continuous run as one row and handles a rep with no recovery', () => {
    expect(groupBlocks(buildSession('easy', SEED_STATE))).toHaveLength(1);
    const lone: Block[] = [{ label: 'rep', durationSec: 60, speedKmh: 11, inclinePct: 1 }];
    expect(groupBlocks(lone)).toEqual([{ kind: 'repeat', count: 1, work: lone[0] }]);
  });
});

describe('weekTotals', () => {
  it('counts planned running minutes and logged running time in the week only', () => {
    const sessions = [session('b', '2026-12-09', 'easy'), session('c', '2026-12-11', 'easy', 'skipped')];
    const base: Log = { id: '1', sessionId: 'b', date: '2026-12-09', type: 'easy', status: 'done', completedSec: 1800, pain: 'none' };
    const logs: Log[] = [
      base,
      { ...base, id: '2', date: '2026-12-06' },
      { ...base, id: '3', type: 'cross' },
      { ...base, id: '4', status: 'skipped' },
    ];
    expect(weekTotals(sessions, logs, '2026-12-07')).toEqual({ plannedMin: 30, doneMin: 30 });
  });
});

describe('moveOptions', () => {
  it('lists all seven days with a reason for each day that is not allowed', () => {
    const week = [session('a', '2026-12-07', 'intervals'), session('d', '2026-12-13', 'long')];
    const options = moveOptions(week, 'a', '2026-12-07', '2026-12-08');
    expect(options).toHaveLength(7);
    expect(options[0]?.check).toEqual({ ok: false, reason: 'Mon 7 Dec has already passed.' });
    expect(options[1]?.check.ok).toBe(true);
    const sat = options[5]?.check;
    expect(sat?.ok).toBe(false);
  });
});
