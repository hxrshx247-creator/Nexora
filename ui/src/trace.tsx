/**
 * The "recurrence trace" graphic language: incidents sit on one line through time, and a match is an arc
 * that loops back from the new incident to the past one. Every mark maps to a record; colours come from
 * Jira tokens so both themes work.
 */
import type { IncidentRow } from '../../src/shared/types';
import { Link } from './components';
import { gapText, stripLayout } from './traceLayout';

const dayMonth = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** The single-stroke "recurs" glyph: a line that leaves and loops back. */
export function RecursGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg className="glyph" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M3 17c4 0 5-10 9-10s3 8 0 8-2-10 9-10" />
    </svg>
  );
}

/** Panel header: the past incident and this one on a line, with the match drawn as an arc between them. */
export function RecurrenceArc(props: { pastKey: string; pastAt?: string; newKey: string; newAt?: string; score: number }) {
  const gap = gapText(props.pastAt, props.newAt);
  return (
    <figure className="trace-arc" aria-label={`${props.newKey} loops back to ${props.pastKey}${gap ? ` ${gap}` : ''}, match ${props.score.toFixed(2)}`}>
      {gap && <div className="arc-label mono">came back {gap}</div>}
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden>
        <line x1="0" y1="26" x2="100" y2="26" className="arc-base" vectorEffect="non-scaling-stroke" />
        <path d="M1 26 C 1 -6, 99 -6, 99 26" className="arc-loop draw" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="arc-node past">
        <span className="node-dot" />
        <span className="mono">{props.pastKey}</span>
        <span className="arc-date">{dayMonth(props.pastAt)}</span>
      </div>
      <div className="arc-node now">
        <span className="node-dot" />
        <span className="mono">{props.newKey}</span>
        <span className="arc-date">{dayMonth(props.newAt) || 'now'}</span>
      </div>
    </figure>
  );
}

/** Dashboard: a thin strip of every tracked incident through time; recurrences loop back as arcs. */
export function RecurrenceStrip({ rows }: { rows: IncidentRow[] }) {
  const { nodes, arcs, ticks } = stripLayout(rows);
  if (nodes.length < 2) return null;
  const BASE = 46;
  return (
    <section className="card trace-strip">
      <div className="section-head">
        <h2>
          <RecursGlyph /> Recurrence trace
        </h2>
        <span className="muted small">
          {arcs.length
            ? `${arcs.length} incident${arcs.length > 1 ? 's' : ''} looped back to an earlier one`
            : 'No incident has looped back yet'}
        </span>
      </div>
      <div className="strip" role="img" aria-label={`${nodes.length} incidents through time. ${arcs.map((a) => `${a.from} matches ${a.to}`).join('. ')}`}>
        <svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden>
          <line x1="0" y1={BASE} x2="100" y2={BASE} className="strip-base" vectorEffect="non-scaling-stroke" />
          {ticks.map((t) => (
            <line key={t.x} x1={t.x} x2={t.x} y1={BASE - 3} y2={BASE + 3} className="strip-tick" vectorEffect="non-scaling-stroke" />
          ))}
          {arcs.map((a) => {
            const top = BASE - a.h * 42;
            return (
              <path
                key={`${a.from}-${a.to}`}
                d={`M${a.x1} ${BASE} C ${a.x1} ${top}, ${a.x2} ${top}, ${a.x2} ${BASE}`}
                className="strip-arc draw"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        {nodes.map((n) => (
          <Link key={n.key} href={n.url} className={`strip-node${n.matched ? ' matched' : ''}`}>
            <span className="node-dot" style={{ left: `${n.x}%` }} title={`${n.key} · ${dayMonth(n.at)} · ${n.summary}`} />
            {n.matched && (
              <span className="strip-key mono" style={{ left: `${n.x}%` }}>
                {n.key}
              </span>
            )}
          </Link>
        ))}
        {ticks.map((t) => (
          <span key={t.x} className="strip-month mono" style={{ left: `${t.x}%` }}>
            {t.label}
          </span>
        ))}
      </div>
    </section>
  );
}
