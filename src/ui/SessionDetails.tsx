/** A session's heading, total, reason and treadmill blocks, laid out like a console readout. */
import { describeLevel, type Block, type PlannedSession } from '../engine';
import { blockName, formatClock, formatSpeed, groupBlocks, sessionName, totalSec, type BlockRow } from '../app/views';

const REST_WORD: Partial<Record<Block['label'], string>> = { walk: 'walk', recovery: 'jog' };

function Speed({ block, isCross }: { block: Block; isCross: boolean }) {
  if (isCross) {
    const effort = block.label === 'rep' || block.label === 'stride' ? 'hard' : 'easy';
    return <span className="font-display text-2xl font-semibold">{effort}</span>;
  }
  return (
    <span className="whitespace-nowrap">
      <span className="font-display text-5xl font-semibold leading-none text-cobalt tabular-nums">{formatSpeed(block.speedKmh)}</span>
      <span className="ml-1 text-base text-muted">km/h</span>
    </span>
  );
}

function restLine(row: Extract<BlockRow, { kind: 'repeat' }>, isCross: boolean): string | undefined {
  if (!row.rest) return undefined;
  const between = row.work.label === 'rep' ? 'between reps' : 'after each';
  const how = isCross ? 'easy' : `${REST_WORD[row.rest.label] ?? 'easy'} at ${formatSpeed(row.rest.speedKmh)} km/h`;
  return `${formatClock(row.rest.durationSec)} ${how} ${between}`;
}

function Row({ row, isCross }: { row: BlockRow; isCross: boolean }) {
  const block = row.kind === 'single' ? row.block : row.work;
  const duration = row.kind === 'single' ? formatClock(block.durationSec) : `${row.count} × ${formatClock(block.durationSec)}`;
  const label = isCross && block.label === 'steady' ? 'Steady, easy effort' : blockName(block.label);
  const rest = row.kind === 'repeat' ? restLine(row, isCross) : undefined;
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-3">
      <div>
        <p className="text-lg font-medium">{label}</p>
        <p className="font-display text-3xl font-semibold leading-tight tabular-nums">{duration}</p>
        {rest && <p className="text-base text-muted">{rest}</p>}
      </div>
      <div className="text-right">
        <Speed block={block} isCross={isCross} />
      </div>
    </li>
  );
}

function subtitle(session: PlannedSession): string | undefined {
  const rep = session.blocks.find((b) => b.label === 'rep');
  if (session.type === 'intervals' && session.intervalLevel !== undefined && rep) {
    return `${describeLevel(session.intervalLevel)} at ${formatSpeed(rep.speedKmh)} km/h`;
  }
  if (session.type === 'cross') return `On a bike or rower, instead of ${session.replaces === 'intervals' ? 'intervals' : 'running'}`;
  return undefined;
}

/** Incline note: one line when every block shares the same incline. */
function inclineNote(blocks: readonly Block[]): string | undefined {
  const inclines = new Set(blocks.map((b) => b.inclinePct));
  if (inclines.size !== 1) return undefined;
  const [incline] = [...inclines];
  return incline ? `Incline ${incline}% throughout` : undefined;
}

/** Long names ("Cross-training") step down a size so they stay on one line on a phone. */
function headingSize(session: PlannedSession, compact: boolean): string {
  if (compact) return 'text-4xl';
  return sessionName(session.type).length > 10 ? 'text-5xl' : 'text-6xl';
}

interface SessionDetailsProps {
  session: PlannedSession;
  /** Shown above the name, e.g. "Today" or "Tomorrow". */
  when?: string;
  compact?: boolean;
}

export function SessionDetails({ session, when, compact = false }: SessionDetailsProps) {
  const isCross = session.type === 'cross';
  const sub = subtitle(session);
  const incline = inclineNote(session.blocks);
  return (
    <section aria-label={`${sessionName(session.type)} details`}>
      {when && <p className="text-lg text-muted">{when}</p>}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <h2 className={`font-display font-bold leading-none ${headingSize(session, compact)}`}>{sessionName(session.type)}</h2>
        <p className="pb-1 text-right">
          <span className="font-display text-3xl font-semibold tabular-nums">{formatClock(totalSec(session.blocks))}</span>
          <span className="ml-1 text-muted">total</span>
        </p>
      </div>
      {sub && <p className="mt-1 text-lg">{sub}</p>}
      {session.reason && (
        <p className="mt-4 rounded-xl border-l-8 border-amber bg-amber/15 px-4 py-3 text-lg leading-snug">{session.reason}</p>
      )}
      {!compact && (
        <>
          <ul className="mt-3 divide-y divide-line">
            {groupBlocks(session.blocks).map((row, i) => (
              <Row key={i} row={row} isCross={isCross} />
            ))}
          </ul>
          {incline && !isCross && <p className="mt-1 text-base text-muted">{incline}</p>}
        </>
      )}
    </section>
  );
}
