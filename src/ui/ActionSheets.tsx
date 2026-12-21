/** Move and Skip sheets. Moves the hard rules don't allow are greyed out with the reason. */
import { useState } from 'react';
import { formatDay, type PlannedSession } from '../engine';
import { sessionName, type MoveOption } from '../app/views';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { errorMessage } from './useRunBoy';

interface MoveSheetProps {
  session: PlannedSession;
  options: MoveOption[];
  today: string;
  onMove: (date: string) => Promise<string>;
  onDone: (message: string) => void;
  onClose: () => void;
}

export function MoveSheet({ session, options, today, onMove, onDone, onClose }: MoveSheetProps) {
  const [error, setError] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);

  const handleMove = async (date: string) => {
    setIsBusy(true);
    try {
      onDone(await onMove(date));
    } catch (e) {
      setError(errorMessage(e));
      setIsBusy(false);
    }
  };

  return (
    <Sheet title={`Move ${sessionName(session.type).toLowerCase()}`} onClose={onClose}>
      <p className="-mt-2 mb-3 text-lg text-muted">Now on {formatDay(session.date)}</p>
      <ul className="space-y-2">
        {options.map(({ date, check }) => {
          const label = date === today ? `Today, ${formatDay(date)}` : formatDay(date);
          if (date === session.date) return null;
          return (
            <li key={date}>
              {check.ok ? (
                <Button className="w-full text-left" disabled={isBusy} onClick={() => handleMove(date)}>
                  {label}
                </Button>
              ) : (
                <div className="rounded-2xl border-2 border-dashed border-line px-5 py-3 text-muted" aria-disabled="true">
                  <p className="text-lg font-semibold">{label}</p>
                  <p className="text-base">{check.reason}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-3 text-lg text-alarm">{error}</p>}
    </Sheet>
  );
}

interface SkipSheetProps {
  session: PlannedSession;
  onSkip: () => Promise<string>;
  onDone: (message: string) => void;
  onClose: () => void;
}

function skipExplanation(session: PlannedSession): string {
  const type = session.replaces ?? session.type;
  if (type === 'intervals' || type === 'long') {
    return 'It moves to the next day that keeps 48 hours between intervals and the long run. If no day fits, it is dropped this week.';
  }
  return 'It is dropped. Missed runs are not made up, so the week never stacks sessions.';
}

export function SkipSheet({ session, onSkip, onDone, onClose }: SkipSheetProps) {
  const [error, setError] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);

  const handleSkip = async () => {
    setIsBusy(true);
    try {
      onDone(await onSkip());
    } catch (e) {
      setError(errorMessage(e));
      setIsBusy(false);
    }
  };

  return (
    <Sheet title={`Skip ${sessionName(session.type).toLowerCase()} on ${formatDay(session.date)}?`} onClose={onClose}>
      <p className="text-lg">{skipExplanation(session)}</p>
      {error && <p role="alert" className="mt-3 text-lg text-alarm">{error}</p>}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Button onClick={onClose}>Keep it</Button>
        <Button variant="danger" disabled={isBusy} onClick={handleSkip}>Skip</Button>
      </div>
    </Sheet>
  );
}
