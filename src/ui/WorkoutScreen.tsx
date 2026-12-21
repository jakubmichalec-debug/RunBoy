/**
 * Full-screen guided workout: the current speed very large, a countdown, the next
 * block, beeps 3 s before each change, Pause and End early. Time comes from timestamps.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Block } from '../engine';
import { beepSchedule, beepsDue, elapsedSec, positionAt, type ActiveWorkout } from '../app/workout';
import { blockName, formatClock, formatSpeed, sessionName } from '../app/views';
import { Button } from './Button';
import { useWakeLock, type Beeper } from './feedback';

const TICK_MS = 250;
const COUNTDOWN_SEC = 3;

interface WorkoutScreenProps {
  workout: ActiveWorkout;
  beeper: Beeper;
  onPause: () => void;
  onResume: () => void;
  /** End early (or finish): `elapsed` is the time done in seconds. */
  onEnd: (elapsed: number) => void;
}

/** "Rep 3 of 5", "Stride 2 of 4", or the plain block name. */
function blockTitle(blocks: readonly Block[], index: number): string {
  const block = blocks[index];
  if (!block) return '';
  if (block.label !== 'rep' && block.label !== 'stride') return blockName(block.label);
  const same = blocks.filter((b) => b.label === block.label);
  const number = blocks.slice(0, index).filter((b) => b.label === block.label).length + 1;
  return `${block.label === 'rep' ? 'Rep' : 'Stride'} ${number} of ${same.length}`;
}

function describeNext(block: Block | undefined, isCross: boolean): string {
  if (!block) return 'Next: finish';
  const effort = block.label === 'rep' || block.label === 'stride' ? 'hard' : 'easy';
  const how = isCross ? effort : `at ${formatSpeed(block.speedKmh)} km/h`;
  return `Next: ${blockName(block.label).toLowerCase()} ${formatClock(block.durationSec)} ${how}`;
}

export function WorkoutScreen({ workout, beeper, onPause, onResume, onEnd }: WorkoutScreenProps) {
  const [now, setNow] = useState(() => Date.now());
  const [isConfirmingEnd, setIsConfirmingEnd] = useState(false);
  const blocks = workout.session.blocks;
  const schedule = useMemo(() => beepSchedule(blocks), [blocks]);
  const isPaused = workout.pausedAt !== undefined;
  const elapsed = elapsedSec(workout, now);
  const lastElapsed = useRef(elapsed);
  const pos = positionAt(blocks, elapsed);
  const isWakeLocked = useWakeLock(!pos.isFinished);
  const isCross = workout.session.type === 'cross';

  // Tick from the clock; the interval only triggers re-renders, it never counts time.
  useEffect(() => {
    if (isPaused || pos.isFinished) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    const onVisible = () => setNow(Date.now());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isPaused, pos.isFinished]);

  // Play the beeps reached since the last reading (late ones are dropped in beepsDue).
  useEffect(() => {
    for (const beep of beepsDue(schedule, lastElapsed.current, elapsed)) beeper.play(beep.kind);
    lastElapsed.current = elapsed;
  }, [elapsed, schedule, beeper]);

  const block = pos.block;
  const isCountdown = !isPaused && !pos.isFinished && pos.blockRemainingSec <= COUNTDOWN_SEC;
  const share = block ? pos.blockElapsedSec / block.durationSec : 1;
  const theme = isCountdown ? 'bg-amber text-ink' : 'bg-ink text-white';
  const subtle = isCountdown ? 'text-ink/70' : 'text-white/65';

  const handleResume = () => {
    beeper.unlock();
    setNow(Date.now());
    onResume();
  };

  return (
    <div className={`fixed inset-0 z-30 flex flex-col px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] overscroll-contain transition-colors duration-150 ${theme}`} role="dialog" aria-modal="true" aria-label="Guided workout">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className={`text-lg ${subtle}`}>{sessionName(workout.session.type)}</p>
          <p className="font-display text-4xl font-semibold leading-tight" aria-live="polite">
            {pos.isFinished ? 'Finished' : blockTitle(blocks, pos.index)}
          </p>
        </div>
        <p className="text-right">
          <span className="block font-display text-3xl font-semibold tabular-nums">{formatClock(Math.ceil(pos.totalSec - pos.elapsedSec))}</span>
          <span className={`text-base ${subtle}`}>left of {formatClock(pos.totalSec)}</span>
        </p>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        {pos.isFinished ? (
          <p className="font-display text-[22vw] font-bold leading-none sm:text-9xl">Done</p>
        ) : (
          <>
            {isCross ? (
              <p className="font-display text-[24vw] font-bold leading-none sm:text-[10rem]">{block?.label === 'rep' || block?.label === 'stride' ? 'Hard' : 'Easy'}</p>
            ) : (
              <p className="leading-none">
                <span className="font-display text-[42vw] font-bold tabular-nums sm:text-[14rem]">{formatSpeed(block?.speedKmh ?? 0)}</span>
                <span className={`block text-2xl ${subtle}`}>km/h{block && block.inclinePct > 0 ? `, incline ${block.inclinePct}%` : ''}</span>
              </p>
            )}
            <p className="mt-6 font-display text-8xl font-semibold tabular-nums" aria-label={`${Math.ceil(pos.blockRemainingSec)} seconds left in this block`}>
              {formatClock(Math.ceil(pos.blockRemainingSec))}
            </p>
            <div className={`mt-4 h-3 w-full overflow-hidden rounded-full ${isCountdown ? 'bg-ink/20' : 'bg-white/20'}`} aria-hidden="true">
              <div className={`h-full ${isCountdown ? 'bg-ink' : 'bg-cobalt'}`} style={{ width: `${Math.min(1, share) * 100}%` }} />
            </div>
            <p className="mt-4 text-2xl">{describeNext(pos.next, isCross)}</p>
          </>
        )}
      </div>

      <footer className="space-y-3">
        {!beeper.isReady() && !pos.isFinished && (
          <button type="button" onClick={() => { beeper.unlock(); setNow(Date.now()); }} className={`w-full min-h-12 rounded-xl border-2 border-current text-lg ${subtle}`}>
            Tap to turn on beeps
          </button>
        )}
        {!isWakeLocked && !pos.isFinished && <p className={`text-center text-base ${subtle}`}>Screen may turn off. The timer keeps time anyway.</p>}
        {pos.isFinished ? (
          <Button variant="primary" size="lg" className="w-full" onClick={() => onEnd(pos.totalSec)} autoFocus>Check in</Button>
        ) : isConfirmingEnd ? (
          // "Keep going" sits where "End early" was, so a double tap never ends the workout.
          <div key="confirm" className="grid grid-cols-2 gap-3">
            <Button variant="danger" size="lg" onClick={() => onEnd(elapsed)}>End now</Button>
            <Button size="lg" className="text-ink" onClick={() => setIsConfirmingEnd(false)}>Keep going</Button>
          </div>
        ) : (
          <div key="controls" className="grid grid-cols-2 gap-3">
            {isPaused ? (
              <Button variant="primary" size="lg" onClick={handleResume}>Resume</Button>
            ) : (
              <Button size="lg" className="text-ink" onClick={onPause}>Pause</Button>
            )}
            <Button size="lg" className="text-ink" onClick={() => setIsConfirmingEnd(true)}>End early</Button>
          </div>
        )}
        {isPaused && !pos.isFinished && <p className={`text-center text-lg ${subtle}`}>Paused</p>}
      </footer>
    </div>
  );
}
