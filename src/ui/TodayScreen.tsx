/** Home screen: today's session with Done, Skip and Move; a rest day shows the next session. */
import { canMove, formatDay, PHYSIO_NOTE, type PlannedSession } from '../engine';
import type { Snapshot } from '../app/store';
import { formatClock, relativeDay, sessionName, todayView } from '../app/views';
import { Button } from './Button';
import { SessionDetails } from './SessionDetails';

export interface SessionHandlers {
  onStart?: (session: PlannedSession) => void;
  onCheckIn: (session: PlannedSession, status: 'done' | 'partial') => void;
  onMove: (session: PlannedSession) => void;
  onSkip: (session: PlannedSession) => void;
}

interface TodayScreenProps extends SessionHandlers {
  snap: Snapshot;
  onDoToday: (session: PlannedSession) => void;
}

function Missed({ session, onCheckIn, onMove, onSkip }: { session: PlannedSession } & SessionHandlers) {
  return (
    <section className="rounded-2xl border-2 border-amber bg-panel p-4">
      <p className="text-lg">
        <strong>{sessionName(session.type)}</strong> on {formatDay(session.date)} has no check-in.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="primary" className="col-span-2" onClick={() => onCheckIn(session, 'done')}>Check in</Button>
        <Button onClick={() => onMove(session)}>Move</Button>
        <Button onClick={() => onSkip(session)}>Skip</Button>
      </div>
    </section>
  );
}

interface NextUpProps {
  snap: Snapshot;
  next: PlannedSession | undefined;
  /** Offer "Do it today" (only on a rest day). */
  onDoToday?: (s: PlannedSession) => void;
}

function NextUp({ snap, next, onDoToday }: NextUpProps) {
  if (!next) return <p className="text-lg text-muted">Nothing else this week. Next week's plan appears on Monday.</p>;
  const when = relativeDay(next.date, snap.today, formatDay);
  if (!onDoToday) {
    return (
      <div className="rounded-2xl bg-panel p-5">
        <SessionDetails session={next} when={when} compact />
      </div>
    );
  }
  const check = canMove(snap.movable, next.id, snap.today, snap.today);
  return (
    <div className="rounded-2xl bg-panel p-5">
      <SessionDetails session={next} when={when} compact />
      {check.ok ? (
        <Button className="mt-4 w-full" onClick={() => onDoToday(next)}>Do it today</Button>
      ) : (
        <p className="mt-4 text-base text-muted">Can't do it today: {check.reason}</p>
      )}
    </div>
  );
}

export function TodayScreen({ snap, onStart, onCheckIn, onMove, onSkip, onDoToday }: TodayScreenProps) {
  const { session, next, missed } = todayView(snap.sessions, snap.today);
  const handlers = { onCheckIn, onMove, onSkip };
  const log = session && snap.logs.find((l) => l.sessionId === session.id && l.status !== 'skipped');
  const isPlanned = session?.status === 'planned';

  return (
    <div className="space-y-6">
      <p className="text-lg text-muted">{formatDay(snap.today)}</p>

      {snap.state.crossTrainingSince && (
        <p role="note" className="rounded-2xl bg-alarm/10 p-4 text-lg text-alarm">
          Running is paused after sharp pain on {formatDay(snap.state.crossTrainingSince)} until a pain-free check-in. {PHYSIO_NOTE}
        </p>
      )}

      {missed.map((s) => <Missed key={s.id} session={s} {...handlers} />)}

      {session && isPlanned && (
        <>
          <SessionDetails session={session} />
          <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] -mx-5 space-y-2 bg-chalk/95 px-5 pt-3 pb-2 backdrop-blur">
            {onStart && <Button variant="primary" size="lg" className="w-full" onClick={() => onStart(session)}>Start</Button>}
            <div className="grid grid-cols-3 gap-2">
              <Button onClick={() => onCheckIn(session, 'done')}>Done</Button>
              <Button onClick={() => onSkip(session)}>Skip</Button>
              <Button onClick={() => onMove(session)}>Move</Button>
            </div>
          </div>
        </>
      )}

      {session && !isPlanned && (
        <>
          <section className="rounded-2xl bg-ink p-5 text-white">
            <h2 className="font-display text-5xl font-bold">{session.status === 'partial' ? 'Partly done' : 'Done'}</h2>
            <p className="mt-1 text-xl">
              {sessionName(session.type)}
              {log && `, ${formatClock(log.completedSec)}`}
              {log?.effort !== undefined && `, effort ${log.effort}/10`}
            </p>
          </section>
          <NextUp snap={snap} next={next} />
        </>
      )}

      {!session && (
        <>
          <h1 className="font-display text-6xl font-bold leading-none">Rest day</h1>
          <NextUp snap={snap} next={next} onDoToday={onDoToday} />
        </>
      )}
    </div>
  );
}
