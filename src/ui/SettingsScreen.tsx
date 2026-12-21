/** Settings: runs per week, which day does what, speeds and heart rate, the injury flag, and the backup. */
import { useId, useState, type ReactNode } from 'react';
import { formatDay, type ProgressionState, type RunsPerWeek, type Settings } from '../engine';
import {
  easyDaysUsed,
  formFromSettings,
  roleOf,
  setDayRole,
  settingsFromForm,
  type DayRole,
  type SettingsField,
  type SettingsForm,
} from '../app/settingsForm';
import { BackupSection } from './BackupSection';
import { Button } from './Button';
import { errorMessage, type RunBoyActions } from './useRunBoy';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ROLES: { role: DayRole; label: string }[] = [
  { role: 'intervals', label: 'Intervals' },
  { role: 'long', label: 'Long' },
  { role: 'easy', label: 'Easy' },
  { role: 'rest', label: 'Rest' },
];
const RUNS: RunsPerWeek[] = [3, 4, 5];

const listDays = (days: readonly number[]): string => days.map((d) => DAY_NAMES[d]).join(', ');

/** A row of radio buttons drawn as one segmented control. */
function Segmented<T extends string | number>({ name, legend, options, value, onChange, hideLegend = false, columns }: {
  name: string;
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  hideLegend?: boolean;
  /** Grid columns; equal widths by default. */
  columns?: string;
}) {
  return (
    <fieldset className="flex min-w-0 items-center gap-2">
      <legend className={hideLegend ? 'sr-only' : 'mb-2 text-lg font-semibold'}>{legend}</legend>
      <div className={`grid flex-1 gap-1 rounded-2xl bg-chalk p-1 ${columns ?? 'auto-cols-fr grid-flow-col'}`}>
        {options.map((o) => (
          <label
            key={o.value}
            className="grid min-h-12 cursor-pointer place-items-center rounded-xl px-1 text-base font-semibold text-muted has-checked:bg-cobalt has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-cobalt"
          >
            <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function NumberField({ label, unit, value, error, onChange, isDecimal = true, hint }: {
  label: string;
  unit: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  isDecimal?: boolean;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="text-lg font-semibold">{label}</label>
      {hint && <p className="text-base text-muted">{hint}</p>}
      <div className="mt-1 flex items-center gap-3">
        <input
          id={id}
          type="text"
          inputMode={isDecimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`h-14 w-28 rounded-2xl border-2 bg-panel px-4 font-display text-3xl font-semibold tabular-nums ${error ? 'border-alarm' : 'border-line'}`}
        />
        <span className="text-lg text-muted">{unit}</span>
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-base font-semibold text-alarm">{error}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-5 rounded-3xl bg-panel p-5" aria-label={title}>
      <h2 className="font-display text-3xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function WeekFields({ form, settings, today, error, update }: {
  form: SettingsForm;
  settings: Settings;
  today: string;
  error?: string;
  update: (next: SettingsForm) => void;
}) {
  const used = easyDaysUsed(form);
  const spare = form.easyDays.filter((d) => !used.includes(d) && d !== form.intervalsDay && d !== form.longDay);
  const scheduled = settings.runsPerWeekFrom && settings.runsPerWeekFrom.date > today ? settings.runsPerWeekFrom : undefined;
  return (
    <Section title="Your week">
      <div>
        <Segmented
          name="runs"
          legend="Runs per week"
          options={RUNS.map((r) => ({ value: r, label: String(r) }))}
          value={form.runsPerWeek}
          onChange={(runsPerWeek) => update({ ...form, runsPerWeek })}
        />
        {scheduled && (
          <p className="mt-2 text-base text-muted">
            Planned: {scheduled.runsPerWeek} runs a week from {formatDay(scheduled.date)}. Picking another number here replaces that.
          </p>
        )}
      </div>
      <div className="grid gap-2">
        <p className="text-lg font-semibold">Days</p>
        {DAY_NAMES.map((day, index) => (
          <div key={day} className="flex items-center gap-2">
            <span aria-hidden className="w-11 shrink-0 text-lg font-semibold">{day}</span>
            <Segmented
              name={`day-${index}`}
              legend={day}
              hideLegend
              columns="grid-cols-[1.7fr_1fr_1fr_1fr]"
              options={ROLES.map((r) => ({ value: r.role, label: r.label }))}
              value={roleOf(form, index)}
              onChange={(role) => update(setDayRole(form, index, role))}
            />
          </div>
        ))}
        <p className="text-base text-muted">
          {used.length > 0 ? `With ${form.runsPerWeek} runs, easy runs go on ${listDays(used)}.` : 'No easy runs with this number of runs.'}
          {spare.length > 0 && ` ${listDays(spare)} ${spare.length > 1 ? 'are' : 'is'} spare for weeks with more runs.`}
          {' '}To move intervals or the long run, pick its new day.
        </p>
        {error && <p role="alert" data-days-error className="text-base font-semibold text-alarm">{error}</p>}
      </div>
    </Section>
  );
}

export function SettingsScreen({ settings, state, today, dataStamp, actions, onNotice, onRestored }: {
  settings: Settings;
  dataStamp: unknown;
  state: ProgressionState;
  today: string;
  actions: RunBoyActions;
  onNotice: (message: string) => void;
  onRestored: () => void;
}) {
  const initial = formFromSettings(settings, state, today);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<SettingsField, string>>>({});
  const [isSaving, setIsSaving] = useState(false);
  const isDirty = JSON.stringify(form) !== JSON.stringify(initial);

  const update = (next: SettingsForm) => {
    setForm(next);
    setErrors({});
  };
  const field = (key: 'maxHr' | 'easyHrCap' | 'easySpeedKmh' | 'intervalSpeedKmh' | 'inclinePct') => ({
    value: form[key],
    error: errors[key],
    onChange: (value: string) => update({ ...form, [key]: value }),
  });

  const save = async () => {
    const result = settingsFromForm(form, settings, today);
    if (!result.ok) {
      setErrors(result.errors);
      // Take the user to the first thing to fix once it is on screen.
      requestAnimationFrame(() => {
        const first = document.querySelector<HTMLElement>('[aria-invalid="true"], [data-days-error]');
        first?.scrollIntoView({ block: 'center' });
        if (first instanceof HTMLInputElement) first.focus();
      });
      return;
    }
    setIsSaving(true);
    try {
      // A change re-mounts this screen with the saved values (App keys it on the settings).
      onNotice(await actions.saveSettings(result.settings, result.intervalSpeedKmh));
    } catch (e) {
      onNotice(errorMessage(e));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={`grid gap-5 ${isDirty ? 'pb-24' : ''}`}>
      <h1 className="font-display text-5xl font-semibold">Settings</h1>

      <WeekFields form={form} settings={settings} today={today} error={errors.days} update={update} />

      <Section title="Speeds and heart rate">
        <NumberField label="Easy speed" unit="km/h" {...field('easySpeedKmh')} hint="For easy and long runs." />
        <NumberField label="Interval speed" unit="km/h" {...field('intervalSpeedKmh')} hint="Rep speed. Check-ins also change it." />
        <NumberField label="Incline" unit="%" {...field('inclinePct')} />
        <NumberField label="Max HR" unit="bpm" isDecimal={false} {...field('maxHr')} />
        <NumberField label="Easy HR cap" unit="bpm" isDecimal={false} {...field('easyHrCap')} />
      </Section>

      <Section title="Injury">
        <label className="flex cursor-pointer items-start gap-4">
          <input
            type="checkbox"
            role="switch"
            aria-describedby="injury-help"
            checked={form.injuryFlag}
            onChange={(e) => update({ ...form, injuryFlag: e.target.checked })}
            className="peer sr-only"
          />
          <span
            aria-hidden
            className="relative mt-1 h-9 w-16 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-alarm peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-cobalt after:absolute after:top-1 after:left-1 after:h-7 after:w-7 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-7"
          />
          <span>
            <span className="block text-lg font-semibold">Niggle: shins or knees</span>
            <span id="injury-help" className="block text-base text-muted">While on, no session gets longer and the long run stays at 45 min or less.</span>
          </span>
        </label>
      </Section>

      <BackupSection today={today} dataStamp={dataStamp} actions={actions} onNotice={onNotice} onRestored={onRestored} />

      {isDirty && (
        <div className="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 border-t border-line bg-panel/95 px-5 py-3 backdrop-blur">
          <div className="mx-auto grid max-w-xl grid-cols-[1fr_2fr] gap-3">
            <Button onClick={() => update(initial)} disabled={isSaving}>Undo</Button>
            <Button variant="primary" onClick={() => void save()} disabled={isSaving}>
              {isSaving ? 'Saving…' : 'Save and re-plan'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
