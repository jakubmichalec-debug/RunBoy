/** Seven days with planned and completed sessions, time done vs planned, and Move and Skip. */
import { formatDay, type Log, type PlannedSession } from '../engine';
import type { Snapshot } from '../app/store';
import { formatClock, sessionName, totalSec, weekDates, weekTotals } from '../app/views';
import { Button } from './Button';
import type { SessionHandlers } from './TodayScreen';

const STATUS_TEXT: Record<PlannedSession['status'], string> = {
  planned: '',
  done: 'Done',
  partial: 'Partly done',
  skipped: 'Skipped',
  moved: 'Moved',
};

function SessionLine({ session, log, today, onMove, onSkip }: {
  session: PlannedSession;
  log: Log | undefined;
  today: string;
  onMove: SessionHandlers['onMove'];
  onSkip: SessionHandlers['onSkip'];
}) {
  const isGone = session.status === 'skipped' || session.status === 'moved';
  const isOpen = session.status === 'planned' && session.date >= today;
  const isMissed = session.status === 'planned' && session.date < today;
  const minutes = log ? formatClock(log.completedSec) : formatClock(totalSec(session.blocks));
  const level = session.type === 'intervals' && session.intervalLevel ? `, L${session.intervalLevel}` : '';
  const status = isMissed ? 'No check-in' : STATUS_TEXT[session.status];
  return (
    <div className={isGone ? 'text-muted' : ''}>
      <div className="flex items-baseline justify-between gap-3">
        <p className={`text-xl font-semibold ${isGone ? 'line-through decoration-2' : ''}`}>
          {sessionName(session.type)}
          <span className="font-normal">{level}</span>
        </p>
        <p className="font-display text-2xl font-semibold tabular-nums">{minutes}</p>
      </div>
      {(status || session.reason) && (
        <p className="text-base text-muted">
          {status && <span className={session.status === 'done' ? 'font-semibold text-cobalt' : 'font-semibold'}>{session.reason ? `${status}. ` : status}</span>}
          {session.reason}
        </p>
      )}
      {isOpen && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button onClick={() => onMove(session)}>Move</Button>
          <Button onClick={() => onSkip(session)}>Skip</Button>
        </div>
      )}
    </div>
  );
}

export function WeekScreen({ snap, onMove, onSkip }: { snap: Snapshot } & Pick<SessionHandlers, 'onMove' | 'onSkip'>) {
  const { week, sessions, logs, today } = snap;
  const totals = weekTotals(sessions, logs, week.weekStart);
  const share = totals.plannedMin > 0 ? Math.min(1, totals.doneMin / totals.plannedMin) : 0;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-5xl font-bold leading-none">Week of {formatDay(week.weekStart).replace(/^\w+ /, '')}</h1>
        {week.deload && <p className="mt-1 text-lg">Lighter week: 25% less running, intervals one level down.</p>}
        <p className="mt-4 text-lg">
          <span className="font-display text-4xl font-bold tabular-nums">{totals.doneMin}</span>
          <span className="text-muted"> of {totals.plannedMin} min run</span>
        </p>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Running time done" aria-valuemin={0} aria-valuemax={totals.plannedMin} aria-valuenow={totals.doneMin}>
          <div className="h-full rounded-full bg-cobalt" style={{ width: `${share * 100}%` }} />
        </div>
        {week.capMin !== undefined && <p className="mt-2 text-base text-muted">Limit this week: {Math.round(week.capMin)} min (no more than 10% over last week)</p>}
      </header>

      <ol className="divide-y divide-line rounded-2xl bg-panel">
        {weekDates(week.weekStart).map((date) => {
          const daySessions = sessions.filter((s) => s.date === date);
          const isToday = date === today;
          const [weekday = '', dayNum = ''] = formatDay(date).split(' ');
          return (
            <li key={date} className={`grid grid-cols-[3.5rem_1fr] gap-3 p-4 ${isToday ? 'border-l-8 border-cobalt' : 'border-l-8 border-transparent'}`} aria-current={isToday ? 'date' : undefined}>
              <div className="leading-none">
                <p className="text-base text-muted">{weekday}</p>
                <p className="font-display text-4xl font-bold">{dayNum}</p>
              </div>
              <div className="space-y-3">
                {daySessions.length === 0 && <p className="pt-2 text-lg text-muted">Rest</p>}
                {daySessions.map((s) => (
                  <SessionLine key={s.id} session={s} log={logs.find((l) => l.sessionId === s.id && l.status !== 'skipped')} today={today} onMove={onMove} onSkip={onSkip} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      {week.notes.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold">About this week</h2>
          <ul className="mt-2 space-y-1 text-base text-muted">
            {week.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
