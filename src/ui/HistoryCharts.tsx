/**
 * The three History charts (Recharts, loaded only when History opens).
 * One measure per axis: speed and heart rate get two stacked charts that share
 * the time axis, never a second y-axis. Each chart has its numbers in a table too.
 */
import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDay } from '../engine';
import { formatSpeed, sessionName } from '../app/views';
import type { AerobicPoint, IntervalPoint, WeekMinutes } from '../app/history';

const COLORS = {
  done: '#2447f5', // cobalt: the series
  planned: '#7d92f7', // lighter cobalt: the plan (validated pair; the table view is its contrast relief)
  grid: '#e6eaef',
  axis: '#c3cad3',
  text: '#566173',
  surface: '#ffffff',
  cap: '#c8102e',
};
const CHART_HEIGHT = 190;
const SMALL_CHART_HEIGHT = 150;
const tick = { fill: COLORS.text, fontSize: 13 };
const dot = { r: 4, fill: COLORS.done, stroke: COLORS.surface, strokeWidth: 2 };
const activeDot = { r: 6, fill: COLORS.done, stroke: COLORS.surface, strokeWidth: 2 };

interface Axis {
  domain: [number, number];
  ticks: number[];
}

function evenAxis(min: number, max: number, step: number): Axis {
  const low = Math.floor((min - step / 2) / step) * step;
  const high = Math.ceil((max + step / 2) / step) * step;
  const count = Math.round((high - low) / step);
  const ticks = Array.from({ length: count + 1 }, (_, i) => Math.round((low + i * step) * 10) / 10);
  return { domain: [ticks[0] ?? low, ticks.at(-1) ?? high], ticks };
}

/** Clean speed ticks (steps of 0.2, 0.5 or 1 km/h) with a little room around the data. */
export function speedAxis(values: readonly number[]): Axis {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  return evenAxis(min, max, range <= 0.8 ? 0.2 : range <= 2.5 ? 0.5 : 1);
}

/** Heart-rate ticks in steps of 5 or 10 bpm, always including the easy cap. */
export function hrAxis(values: readonly number[], cap: number): Axis {
  const min = Math.min(...values, cap);
  const max = Math.max(...values, cap);
  return evenAxis(min, max, max - min <= 25 ? 5 : 10);
}

/** "7 Dec" */
export const shortDate = (date: string): string => formatDay(date).split(' ').slice(1).join(' ');

function Card({ title, subtitle, summary, table, children }: {
  title: string;
  subtitle: string;
  summary: string;
  table: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl bg-panel p-4 pb-3" aria-label={title}>
      <h3 className="font-display text-2xl font-semibold">{title}</h3>
      <p className="mb-3 text-base text-muted">{subtitle}</p>
      <div role="img" aria-label={summary}>{children}</div>
      <details className="mt-2">
        <summary className="min-h-11 cursor-pointer content-center text-base font-semibold text-cobalt">Show as table</summary>
        <div className="max-h-72 overflow-y-auto">{table}</div>
      </details>
    </section>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <section className="rounded-3xl bg-panel p-4" aria-label={title}>
      <h3 className="font-display text-2xl font-semibold">{title}</h3>
      <p className="mt-1 text-lg text-muted">{text}</p>
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-left text-base tabular-nums">
      <thead className="text-muted">
        <tr>{head.map((h) => <th key={h} scope="col" className="py-1 pr-3 font-semibold">{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className="border-t border-line">
            {row.map((cell, j) => <td key={j} className="py-1 pr-3">{cell}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The tooltip: values first and strong, what they are second. */
function Tip({ title, lines }: { title: string; lines: { key: string; value: string; label: string; color?: string }[] }) {
  return (
    <div className="rounded-xl border border-line bg-panel px-3 py-2 text-base shadow-lg">
      <p className="text-sm text-muted">{title}</p>
      {lines.map((l) => (
        <p key={l.key} className="flex items-center gap-2">
          {l.color && <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: l.color }} />}
          <span className="font-semibold">{l.value}</span>
          <span className="text-muted">{l.label}</span>
        </p>
      ))}
    </div>
  );
}

const axisProps = { tick, tickLine: false, axisLine: { stroke: COLORS.axis } } as const;
const yAxisProps = { tick, tickLine: false, axisLine: false, width: 40 } as const;

export function IntervalChart({ points }: { points: IntervalPoint[] }) {
  const title = 'Interval speed';
  if (points.length === 0) return <Empty title={title} text="No interval sessions checked in yet." />;
  const first = points[0];
  const last = points.at(-1);
  // Label the level only where it changes, not on every point.
  const data = points.map((p, i) => ({ ...p, levelLabel: i === 0 || points[i - 1]?.level !== p.level ? `L${p.level}` : '' }));
  const summary = `Interval speed from ${formatSpeed(first?.speedKmh ?? 0)} to ${formatSpeed(last?.speedKmh ?? 0)} km/h over ${points.length} sessions, now at level ${last?.level}.`;
  return (
    <Card
      title={title}
      subtitle="Rep speed in km/h, marked with the level where it changes"
      summary={summary}
      table={
        <Table
          head={['Date', 'km/h', 'Level', 'Effort']}
          rows={points.map((p) => [shortDate(p.date), formatSpeed(p.speedKmh), `L${p.level}${p.isPartial ? ' (part)' : ''}`, p.effort ? `${p.effort}/10` : '–'])}
        />
      }
    >
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <LineChart data={data} margin={{ top: 24, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={COLORS.grid} />
          <XAxis dataKey="date" tickFormatter={shortDate} {...axisProps} minTickGap={24} />
          <YAxis {...yAxisProps} {...speedAxis(points.map((p) => p.speedKmh))} tickFormatter={(v: number) => formatSpeed(v)} />
          <Tooltip
            cursor={{ stroke: COLORS.axis }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as IntervalPoint | undefined;
              if (!active || !p) return null;
              const detail = `L${p.level}${p.effort ? `, effort ${p.effort}/10` : ''}${p.isPartial ? ', partly done' : ''}`;
              return <Tip title={formatDay(p.date)} lines={[{ key: 's', value: `${formatSpeed(p.speedKmh)} km/h`, label: detail }]} />;
            }}
          />
          <Line
            type="linear"
            dataKey="speedKmh"
            stroke={COLORS.done}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            dot={dot}
            activeDot={activeDot}
            isAnimationActive={false}
            label={{ dataKey: 'levelLabel', position: 'top', offset: 10, fill: '#17233b', fontSize: 14, fontWeight: 600 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </Card>
  );
}

export function AerobicCharts({ points, hrCap }: { points: AerobicPoint[]; hrCap: number }) {
  const title = 'Easy speed and heart rate';
  if (points.length === 0) {
    return <Empty title={title} text="Add your average heart rate when you check in an easy or long run, and it shows up here." />;
  }
  const summary = `${points.length} easy runs. Speed ${points.map((p) => formatSpeed(p.speedKmh)).join(', ')} km/h; average heart rate ${points.map((p) => p.avgHr).join(', ')}.`;
  const tooltip = (
    <Tooltip
      cursor={{ stroke: COLORS.axis }}
      content={({ active, payload }) => {
        const p = payload?.[0]?.payload as AerobicPoint | undefined;
        if (!active || !p) return null;
        return (
          <Tip
            title={`${formatDay(p.date)}, ${sessionName(p.type).toLowerCase()}`}
            lines={[
              { key: 's', value: `${formatSpeed(p.speedKmh)} km/h`, label: 'speed' },
              { key: 'h', value: `${p.avgHr}`, label: 'avg HR' },
            ]}
          />
        );
      }}
    />
  );
  const line = (key: 'speedKmh' | 'avgHr') => (
    <Line type="linear" dataKey={key} stroke={COLORS.done} strokeWidth={2} dot={dot} activeDot={activeDot} isAnimationActive={false} />
  );
  return (
    <Card
      title={title}
      subtitle="Faster at the same heart rate, or a lower heart rate at the same speed, means your aerobic base is growing"
      summary={summary}
      table={
        <Table
          head={['Date', 'Run', 'km/h', 'Avg HR']}
          rows={points.map((p) => [shortDate(p.date), sessionName(p.type), formatSpeed(p.speedKmh), p.avgHr])}
        />
      }
    >
      <p className="text-sm font-semibold text-muted">Speed, km/h</p>
      <ResponsiveContainer width="100%" height={SMALL_CHART_HEIGHT}>
        <LineChart data={points} syncId="aerobic" margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={COLORS.grid} />
          <XAxis dataKey="date" tickFormatter={shortDate} {...axisProps} minTickGap={24} hide />
          <YAxis {...yAxisProps} {...speedAxis(points.map((p) => p.speedKmh))} tickFormatter={(v: number) => formatSpeed(v)} />
          {tooltip}
          {line('speedKmh')}
        </LineChart>
      </ResponsiveContainer>
      <p className="mt-2 text-sm font-semibold text-muted">Average heart rate, bpm (red line: your easy cap, {hrCap})</p>
      <ResponsiveContainer width="100%" height={SMALL_CHART_HEIGHT}>
        <LineChart data={points} syncId="aerobic" margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={COLORS.grid} />
          <XAxis dataKey="date" tickFormatter={shortDate} {...axisProps} minTickGap={24} />
          <YAxis {...yAxisProps} {...hrAxis(points.map((p) => p.avgHr), hrCap)} />
          <ReferenceLine y={hrCap} stroke={COLORS.cap} strokeWidth={1} />
          {tooltip}
          {line('avgHr')}
        </LineChart>
      </ResponsiveContainer>
    </Card>
  );
}

function Legend() {
  const item = (color: string, label: string) => (
    <span className="flex items-center gap-2">
      <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
  return (
    <div className="mb-2 flex gap-5 text-base text-muted">
      {item(COLORS.planned, 'Planned')}
      {item(COLORS.done, 'Run')}
    </div>
  );
}

export function WeeklyChart({ weeks }: { weeks: WeekMinutes[] }) {
  const title = 'Weekly running minutes';
  if (weeks.length === 0) return <Empty title={title} text="Your first week will show up here." />;
  const summary = weeks.map((w) => `Week of ${shortDate(w.weekStart)}: ${w.doneMin} of ${w.plannedMin} minutes run.`).join(' ');
  return (
    <Card
      title={title}
      subtitle="Planned minutes next to the minutes you ran, per week"
      summary={summary}
      table={<Table head={['Week of', 'Planned', 'Run']} rows={weeks.map((w) => [shortDate(w.weekStart), w.plannedMin, w.doneMin])} />}
    >
      <Legend />
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <BarChart data={weeks} barGap={2} barCategoryGap="20%" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={COLORS.grid} />
          <XAxis dataKey="weekStart" tickFormatter={shortDate} {...axisProps} minTickGap={16} />
          <YAxis {...yAxisProps} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: COLORS.grid, opacity: 0.6 }}
            content={({ active, payload }) => {
              const w = payload?.[0]?.payload as WeekMinutes | undefined;
              if (!active || !w) return null;
              return (
                <Tip
                  title={`Week of ${shortDate(w.weekStart)}`}
                  lines={[
                    { key: 'd', value: `${w.doneMin} min`, label: 'run', color: COLORS.done },
                    { key: 'p', value: `${w.plannedMin} min`, label: 'planned', color: COLORS.planned },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="plannedMin" fill={COLORS.planned} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="doneMin" fill={COLORS.done} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </Card>
  );
}

/** All three charts, built from the stored weeks and logs. */
export function HistoryCharts({ intervals, aerobic, weeks, hrCap }: {
  intervals: IntervalPoint[];
  aerobic: AerobicPoint[];
  weeks: WeekMinutes[];
  hrCap: number;
}) {
  return (
    <div className="grid gap-4">
      <IntervalChart points={intervals} />
      <AerobicCharts points={aerobic} hrCap={hrCap} />
      <WeeklyChart weeks={weeks} />
    </div>
  );
}
