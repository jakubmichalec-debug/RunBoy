import { useEffect, useState } from 'react';
import type { PlannedSession } from '../engine';
import { moveOptions } from '../app/views';
import { endEarlyAnswers, pauseWorkout, resumeWorkout, startWorkout, workoutStore, type ActiveWorkout } from '../app/workout';
import { createBeeper } from './feedback';
import { WORKOUT_KEY } from './storageNames';
import { WorkoutScreen } from './WorkoutScreen';
import { MoveSheet, SkipSheet } from './ActionSheets';
import { Button } from './Button';
import { CheckInSheet } from './CheckInSheet';
import { TodayScreen } from './TodayScreen';
import { errorMessage, useRunBoy } from './useRunBoy';
import { WeekScreen } from './WeekScreen';
import { HistoryScreen } from './HistoryScreen';
import { SettingsScreen } from './SettingsScreen';
import { UpdateBanner } from './UpdateBanner';

type Tab = 'today' | 'week' | 'history' | 'settings';
type Panel =
  | { kind: 'checkin'; session: PlannedSession; status: 'done' | 'partial'; repsDone?: number; minutesDone?: number }
  | { kind: 'move'; session: PlannedSession }
  | { kind: 'skip'; session: PlannedSession };

const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Week' },
  { id: 'history', label: 'History' },
  { id: 'settings', label: 'Settings' },
];

const beeper = createBeeper();
const workouts = workoutStore(window.localStorage, WORKOUT_KEY);

export function App() {
  const { load, actions } = useRunBoy();
  const [tab, setTab] = useState<Tab>('today');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [notice, setNotice] = useState<string | undefined>();
  // A workout in progress survives a reload: it is read back and resumes from its timestamps.
  const [workout, setWorkout] = useState<ActiveWorkout | undefined>(() => workouts.load(Date.now()));

  const snapSessions = load.status === 'ready' ? load.snap.sessions : undefined;
  useEffect(() => {
    // Drop the stored workout once its session is checked in or skipped. A session that is
    // not in the snapshot (a run past Sunday midnight sees the next week) is left alone.
    if (!workout || !snapSessions) return;
    const session = snapSessions.find((s) => s.id === workout.session.id);
    if (session && session.status !== 'planned') {
      workouts.clear();
      setWorkout(undefined);
    }
  }, [workout, snapSessions]);

  const updateWorkout = (next: ActiveWorkout | undefined) => {
    // The workout is kept in memory even if the phone refuses to store it.
    if (next) workouts.save(next);
    else workouts.clear();
    setWorkout(next);
  };

  if (load.status === 'loading') {
    return <main className="grid min-h-dvh place-items-center text-xl text-muted">Loading your plan…</main>;
  }
  if (load.status === 'error') {
    return (
      <main className="mx-auto grid min-h-dvh max-w-xl content-center gap-4 p-6">
        <p role="alert" className="text-xl">{load.message}</p>
        <Button variant="primary" size="lg" onClick={() => void actions.reload()}>Try again</Button>
      </main>
    );
  }

  const { snap } = load;
  const isWorkoutShown = workout !== undefined && !panel;
  const close = () => setPanel(null);
  const finish = (message: string) => {
    setPanel(null);
    setNotice(message);
  };
  const handlers = {
    onStart: (session: PlannedSession) => {
      beeper.unlock();
      updateWorkout(startWorkout(session, Date.now()));
    },
    onCheckIn: (session: PlannedSession, status: 'done' | 'partial') => setPanel({ kind: 'checkin', session, status }),
    onMove: (session: PlannedSession) => setPanel({ kind: 'move', session }),
    onSkip: (session: PlannedSession) => setPanel({ kind: 'skip', session }),
  };
  const doToday = (session: PlannedSession) => {
    actions.move(session, snap.today).then(setNotice, (e: unknown) => setNotice(errorMessage(e)));
  };

  return (
    <div className="min-h-dvh">
      <main inert={isWorkoutShown} className="mx-auto w-full max-w-xl px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-32">
        {load.warning && <p role="alert" className="mb-4 rounded-2xl bg-alarm/10 p-4 text-lg text-alarm">{load.warning}</p>}
        <div aria-live="polite">
          {/* Not during a workout or an open sheet: a reload would cut them short. */}
          <UpdateBanner isHidden={workout !== undefined || panel !== null} />
          {notice && (
            <button
              type="button"
              onClick={() => setNotice(undefined)}
              className="mb-4 block w-full rounded-2xl bg-ink px-4 py-3 text-left text-lg text-white"
            >
              {notice} <span className="text-white/60">Tap to hide.</span>
            </button>
          )}
        </div>
        {tab === 'today' && <TodayScreen snap={snap} {...handlers} onDoToday={doToday} />}
        {tab === 'week' && <WeekScreen snap={snap} onMove={handlers.onMove} onSkip={handlers.onSkip} />}
        {tab === 'history' && <HistoryScreen snap={snap} />}
        {tab === 'settings' && (
          <SettingsScreen
            // Saved values start a fresh form.
            key={JSON.stringify([snap.settings, snap.state.intervalSpeedKmh, snap.today])}
            settings={snap.settings}
            state={snap.state}
            today={snap.today}
            dataStamp={snap}
            actions={actions}
            onNotice={(message) => {
              setNotice(message);
              window.scrollTo({ top: 0 });
            }}
            onRestored={() => updateWorkout(undefined)}
          />
        )}
      </main>

      <nav inert={isWorkoutShown} aria-label="Screens" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto grid max-w-xl grid-cols-4">
          {TABS.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => {
                  setTab(t.id);
                  window.scrollTo({ top: 0 });
                }}
                className={`h-[5.5rem] w-full font-display text-xl font-semibold ${tab === t.id ? 'text-cobalt' : 'text-muted'}`}
              >
                <span className={`border-b-4 pb-1 ${tab === t.id ? 'border-cobalt' : 'border-transparent'}`}>{t.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {workout && isWorkoutShown && (
        <WorkoutScreen
          workout={workout}
          beeper={beeper}
          onPause={() => updateWorkout(pauseWorkout(workout, Date.now()))}
          onResume={() => updateWorkout(resumeWorkout(workout, Date.now()))}
          onEnd={(elapsed) => {
            // Paused, not cleared: it is dropped once the check-in saves. Closing the
            // sheet without saving brings the workout back to resume or end again.
            updateWorkout(pauseWorkout(workout, Date.now()));
            setPanel({ kind: 'checkin', session: workout.session, ...endEarlyAnswers(workout.session.blocks, elapsed) });
          }}
        />
      )}
      {panel?.kind === 'checkin' && (
        <CheckInSheet
          session={panel.session}
          initialStatus={panel.status}
          initialRepsDone={panel.repsDone}
          initialMinutesDone={panel.minutesDone}
          onSave={async (form) => {
            const result = await actions.checkIn(panel.session, form);
            if (workout?.session.id === panel.session.id) updateWorkout(undefined);
            return result;
          }}
          onClose={close}
        />
      )}
      {panel?.kind === 'move' && (
        <MoveSheet
          session={panel.session}
          options={moveOptions(snap.movable, panel.session.id, snap.week.weekStart, snap.today)}
          today={snap.today}
          onMove={(date) => actions.move(panel.session, date)}
          onDone={finish}
          onClose={close}
        />
      )}
      {panel?.kind === 'skip' && (
        <SkipSheet session={panel.session} onSkip={() => actions.skip(panel.session)} onDone={finish} onClose={close} />
      )}
    </div>
  );
}
