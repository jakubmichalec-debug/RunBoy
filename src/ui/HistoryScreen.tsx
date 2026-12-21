/** History: the three charts and a list of past sessions, newest first. */
import { Component, lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { formatDay, type Log } from '../engine';
import { aerobicSeries, intervalSeries, pastLogs, weeklyMinutes } from '../app/history';
import type { Snapshot } from '../app/store';
import { formatClock, formatSpeed, sessionName } from '../app/views';
import { Button } from './Button';

// Recharts is the biggest part of the app: load it only when History opens.
const loadCharts = () => lazy(() => import('./HistoryCharts').then((m) => ({ default: m.HistoryCharts })));

/** If the charts can't load (offline before they were cached), say so instead of blanking the app. */
class ChartsBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { hasFailed: boolean }> {
  state = { hasFailed: false };

  static getDerivedStateFromError(): { hasFailed: boolean } {
    return { hasFailed: true };
  }

  render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <div role="alert" className="grid gap-3 rounded-3xl bg-panel p-4">
        <p className="text-lg">The charts could not load. Check your connection and try again; your past sessions are below.</p>
        <Button onClick={this.props.onRetry}>Try again</Button>
      </div>
    );
  }
}

const PAGE = 20;
const STATUS: Record<Log['status'], string> = { done: 'Done', partial: 'Partly done', skipped: 'Skipped' };

function details(log: Log): string[] {
  if (log.status === 'skipped') return [];
  const parts = [formatClock(log.completedSec)];
  if (log.repsDone !== undefined && log.status === 'partial') parts.push(`${log.repsDone} reps`);
  if (log.effort !== undefined) parts.push(`effort ${log.effort}/10`);
  if (log.avgHr !== undefined) parts.push(`HR ${log.avgHr}${log.maxHr !== undefined ? `/${log.maxHr}` : ''}`);
  if (log.speedKmh !== undefined) parts.push(`${formatSpeed(log.speedKmh)} km/h`);
  return parts;
}

function LogRow({ log }: { log: Log }) {
  const level = log.type === 'intervals' && log.intervalLevel ? `, L${log.intervalLevel}` : '';
  const pain = log.pain === 'none' ? undefined : `${log.pain === 'sharp' ? 'Sharp' : 'Mild'} pain${log.painLocation ? `, ${log.painLocation}` : ''}`;
  return (
    <li className={`py-3 ${log.status === 'skipped' ? 'text-muted' : ''}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xl font-semibold">
          {sessionName(log.type)}
          <span className="font-normal">{level}</span>
        </p>
        <p className="shrink-0 text-base text-muted">{formatDay(log.date)}</p>
      </div>
      <p className="text-base">
        <span className={`font-semibold ${log.status === 'done' ? 'text-cobalt' : ''}`}>{STATUS[log.status]}</span>
        {details(log).map((d) => <span key={d}> · {d}</span>)}
      </p>
      {pain && <p className={`text-base font-semibold ${log.pain === 'sharp' ? 'text-alarm' : 'text-ink'}`}>{pain}</p>}
      {log.note && <p className="text-base text-muted">“{log.note}”</p>}
    </li>
  );
}

export function HistoryScreen({ snap }: { snap: Snapshot }) {
  const [shown, setShown] = useState(PAGE);
  // A failed lazy import stays failed, so a retry needs a fresh one.
  const [attempt, setAttempt] = useState(0);
  const HistoryCharts = useMemo(() => {
    void attempt;
    return loadCharts();
  }, [attempt]);
  const series = useMemo(
    () => ({
      intervals: intervalSeries(snap.logs, snap.weeks),
      aerobic: aerobicSeries(snap.logs, snap.weeks),
      weeks: weeklyMinutes(snap.logs, snap.weeks),
    }),
    [snap.logs, snap.weeks],
  );
  const logs = pastLogs(snap.logs, snap.today);

  return (
    <div className="grid gap-6">
      <h1 className="font-display text-5xl font-semibold">History</h1>
      <ChartsBoundary key={attempt} onRetry={() => setAttempt((n) => n + 1)}>
        <Suspense fallback={<p className="text-lg text-muted">Loading charts…</p>}>
          <HistoryCharts {...series} hrCap={snap.settings.easyHrCap} />
        </Suspense>
      </ChartsBoundary>

      <section aria-labelledby="past-heading">
        <h2 id="past-heading" className="font-display text-3xl font-semibold">Past sessions</h2>
        {logs.length === 0 ? (
          <p className="mt-1 text-lg text-muted">Nothing checked in yet. Sessions show up here after their check-in.</p>
        ) : (
          <>
            <ul className="divide-y divide-line">{logs.slice(0, shown).map((l) => <LogRow key={l.id} log={l} />)}</ul>
            {logs.length > shown && (
              <Button className="mt-2 w-full" onClick={() => setShown((n) => n + PAGE)}>
                Show {Math.min(PAGE, logs.length - shown)} more
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
