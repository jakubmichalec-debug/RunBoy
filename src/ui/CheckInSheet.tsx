/** Check-in after a session: effort, pain with location, optional HR, speed and note. */
import { useState } from 'react';
import { formatDay, type CheckInResult, type Pain, type PainLocation, type PlannedSession } from '../engine';
import { validateCheckIn, type CheckInForm } from '../app/checkInForm';
import { repCount, sessionName, totalSec } from '../app/views';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { errorMessage } from './useRunBoy';

const EFFORT_WORDS = ['', 'Very easy', 'Very easy', 'Easy', 'Easy', 'Moderate', 'Moderate', 'Hard', 'Very hard', 'Near max', 'All out'];
const PAINS: { value: Pain; label: string }[] = [
  { value: 'none', label: 'No pain' },
  { value: 'mild', label: 'Mild' },
  { value: 'sharp', label: 'Sharp' },
];
const LOCATIONS: { value: PainLocation; label: string }[] = [
  { value: 'shins', label: 'Shins' },
  { value: 'knee', label: 'Knee' },
  { value: 'other', label: 'Other' },
];

const toNumber = (text: string): number | undefined => (text.trim() === '' ? undefined : Number(text.replace(',', '.')));

function Choice<T extends string>({ options, value, onChange, label, tone = 'cobalt' }: {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (v: T) => void;
  label: string;
  tone?: 'cobalt' | 'alarm';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-flow-col auto-cols-fr gap-2">
      {options.map((o) => {
        const on = o.value === value;
        const selected = tone === 'alarm' && o.value !== 'none' ? 'bg-alarm text-white border-alarm' : 'bg-ink text-white border-ink';
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`min-h-14 rounded-xl border-2 text-lg font-semibold ${on ? selected : 'border-ink/15 bg-panel'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Stepper({ label, value, min, max, onChange, unit }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; unit: string }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-lg">{label}</span>
      <div className="flex items-center gap-2">
        <Button aria-label={`Fewer ${unit}`} className="w-14" onClick={() => onChange(clamp(value - 1))}>−</Button>
        <output className="w-16 text-center font-display text-4xl font-semibold tabular-nums" aria-live="polite">{value}</output>
        <Button aria-label={`More ${unit}`} className="w-14" onClick={() => onChange(clamp(value + 1))}>+</Button>
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange, placeholder, decimal = false }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; decimal?: boolean }) {
  return (
    <label className="block">
      <span className="text-base text-muted">{label}</span>
      <input
        inputMode={decimal ? 'decimal' : 'numeric'}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 block min-h-13 w-full rounded-xl border-2 border-ink/15 bg-panel px-3 text-xl tabular-nums"
      />
    </label>
  );
}

function Result({ result, onClose }: { result: CheckInResult; onClose: () => void }) {
  const lines = result.changes.length > 0 ? result.changes : ['Your plan stays the same.'];
  return (
    <div className="space-y-4">
      <ul className="space-y-2 text-lg">
        {lines.map((line) => <li key={line} className="border-l-4 border-cobalt pl-3">{line}</li>)}
      </ul>
      {result.alerts.map((a) => <p key={a} role="alert" className="rounded-xl bg-alarm/10 p-3 text-lg text-alarm">{a}</p>)}
      {result.suggestions.map((s) => <p key={s} className="rounded-xl bg-amber/15 p-3 text-lg">{s}</p>)}
      <Button variant="primary" size="lg" className="w-full" onClick={onClose} autoFocus>Close</Button>
    </div>
  );
}

interface CheckInSheetProps {
  session: PlannedSession;
  initialStatus: CheckInForm['status'];
  /** Filled in from the timer after End early. */
  initialRepsDone?: number;
  initialMinutesDone?: number;
  onSave: (form: CheckInForm) => Promise<CheckInResult>;
  onClose: () => void;
}

export function CheckInSheet({ session, initialStatus, initialRepsDone, initialMinutesDone, onSave, onClose }: CheckInSheetProps) {
  const reps = repCount(session.blocks);
  const fullMin = Math.floor(totalSec(session.blocks) / 60);
  const [status, setStatus] = useState(initialStatus);
  const [effort, setEffort] = useState<number | undefined>();
  const [pain, setPain] = useState<Pain>('none');
  const [location, setLocation] = useState<PainLocation | undefined>();
  const [repsDone, setRepsDone] = useState(Math.min(initialRepsDone ?? reps - 1, reps - 1));
  const [minutesDone, setMinutesDone] = useState(Math.min(fullMin, Math.max(1, initialMinutesDone ?? Math.round(fullMin / 2))));
  const [avgHr, setAvgHr] = useState('');
  const [maxHr, setMaxHr] = useState('');
  const [speed, setSpeed] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [result, setResult] = useState<CheckInResult | undefined>();

  if (result) {
    return <Sheet title="Saved" onClose={onClose}><Result result={result} onClose={onClose} /></Sheet>;
  }

  const handleSave = async () => {
    const form: CheckInForm = {
      status,
      effort: effort ?? 0,
      pain,
      ...(pain !== 'none' && location ? { painLocation: location } : {}),
      ...(status === 'partial' ? (reps > 0 ? { repsDone } : { minutesDone }) : {}),
      ...(toNumber(avgHr) !== undefined ? { avgHr: toNumber(avgHr) } : {}),
      ...(toNumber(maxHr) !== undefined ? { maxHr: toNumber(maxHr) } : {}),
      ...(toNumber(speed) !== undefined ? { speedKmh: toNumber(speed) } : {}),
      ...(note.trim() ? { note } : {}),
    };
    const problems = effort === undefined ? ['Set your effort first.'] : validateCheckIn(form, session);
    setErrors(problems);
    if (problems.length > 0) return;
    setIsSaving(true);
    try {
      setResult(await onSave(form));
    } catch (error) {
      setErrors([errorMessage(error)]);
    } finally {
      setIsSaving(false);
    }
  };

  const steadySpeed = session.blocks.find((b) => b.label === 'steady')?.speedKmh;
  return (
    <Sheet title="How did it go?" onClose={onClose} isDismissible={!isSaving}>
      <p className="-mt-2 mb-4 text-lg text-muted">{sessionName(session.type)}, {formatDay(session.date)}</p>
      <div className="space-y-6">
        <Choice
          label="How much did you do"
          value={status}
          onChange={setStatus}
          options={[{ value: 'done', label: 'All of it' }, { value: 'partial', label: 'Stopped early' }]}
        />
        {status === 'partial' && (reps > 0
          ? <Stepper label="Reps finished" unit="reps" value={repsDone} min={0} max={reps - 1} onChange={setRepsDone} />
          : <Stepper label="Minutes done" unit="minutes" value={minutesDone} min={1} max={fullMin} onChange={setMinutesDone} />)}

        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="effort" className="text-lg">Effort</label>
            <p aria-hidden="true">
              <span className="font-display text-5xl font-bold tabular-nums">{effort ?? '–'}</span>
              <span className="ml-2 text-lg text-muted">{effort ? EFFORT_WORDS[effort] : 'Slide to rate'}</span>
            </p>
          </div>
          <input
            id="effort"
            type="range"
            min={1}
            max={10}
            step={1}
            value={effort ?? 5}
            aria-valuetext={effort ? `${effort} of 10, ${EFFORT_WORDS[effort]}` : 'Not set'}
            onChange={(e) => setEffort(Number(e.target.value))}
            onPointerDown={(e) => setEffort(Number(e.currentTarget.value))}
            onKeyDown={(e) => {
              if (effort === undefined) setEffort(Number(e.currentTarget.value));
            }}
            className={`effort mt-2 w-full ${effort === undefined ? 'is-unset' : ''}`}
          />
          <div className="flex justify-between text-base text-muted"><span>1 easy</span><span>10 all out</span></div>
        </div>

        <div className="space-y-2">
          <p className="text-lg">Pain</p>
          <Choice label="Pain" value={pain} onChange={setPain} options={PAINS} tone="alarm" />
          {pain !== 'none' && <Choice label="Where" value={location} onChange={setLocation} options={LOCATIONS} />}
        </div>

        <details className="rounded-xl border-2 border-ink/10 px-4 py-3">
          <summary className="min-h-10 cursor-pointer text-lg font-medium">Heart rate, speed and note</summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <NumberField label="Average HR" value={avgHr} onChange={setAvgHr} />
            <NumberField label="Max HR" value={maxHr} onChange={setMaxHr} />
            <div className="col-span-2">
              <NumberField label="Actual speed, km/h (if changed)" value={speed} onChange={setSpeed} decimal placeholder={steadySpeed ? String(steadySpeed) : ''} />
            </div>
            <label className="col-span-2 block">
              <span className="text-base text-muted">Note</span>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="mt-1 block w-full rounded-xl border-2 border-ink/15 bg-panel p-3 text-lg" />
            </label>
          </div>
        </details>

        {errors.length > 0 && (
          <ul role="alert" className="space-y-1 text-lg text-alarm">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <Button variant="primary" size="lg" className="w-full" onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Saving…' : 'Save check-in'}
        </Button>
      </div>
    </Sheet>
  );
}
