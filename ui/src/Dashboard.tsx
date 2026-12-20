import { useMemo, useState } from 'react';
import type { ActionItem, DashboardStats, Incident, LadderStage } from '../../src/shared/types';
import { RISK_ORDER } from '../../src/shared/types';
import { call } from './api';
import { ErrorBox, Link, Spinner, StageBadge, useLoad } from './components';
import { STAGE_LABEL, STAGE_TONE, pct, shortDate } from './format';

type IncidentRow = Incident & { matchCount: number };
const RISKY: LadderStage[] = ['CLOSED_NO_EVIDENCE', 'OVERDUE', 'OPEN'];

export function Dashboard() {
  const [service, setService] = useState('');
  const [onlyRisky, setOnlyRisky] = useState(true);
  const stats = useLoad(() => call<DashboardStats>('getDashboardStats'));
  const incidents = useLoad(() => call<IncidentRow[]>('listIncidents', { limit: 50 }));
  const actions = useLoad(
    () => call<ActionItem[]>('listActionItems', { stage: onlyRisky ? RISKY : undefined, service: service || undefined }),
    [service, onlyRisky],
  );
  const services = useMemo(
    () => [...new Set((incidents.data ?? []).flatMap((i) => i.services))].sort(),
    [incidents.data],
  );

  if (stats.loading && !stats.data) return <Spinner label="Loading reliability data" />;
  if (stats.error) return <ErrorBox error={stats.error} onRetry={stats.reload} />;
  const s = stats.data!;
  const totalActions = RISK_ORDER.reduce((n, k) => n + s.actionsByStage[k], 0);
  const flagged = s.actionsByStage.CLOSED_NO_EVIDENCE + s.actionsByStage.OVERDUE;

  return (
    <div className="dashboard">
      <header className="page-head">
        <div>
          <h1>Nexora reliability</h1>
          <p className="muted">Did the fixes from past incidents actually ship?</p>
        </div>
      </header>

      <div className="tiles">
        <Tile label="Incidents tracked" value={String(s.incidentCount)} />
        <Tile label="Possible recurrences" value={String(s.recurrenceCount)} tone={s.recurrenceCount ? 'warning' : undefined} />
        <Tile label="Fixes needing attention" value={String(flagged)} tone={flagged ? 'danger' : 'success'} note="Overdue, or closed without evidence" />
        <Tile label="Fixes marked done" value={pct(s.completionRate)} note={`of ${totalActions} postmortem fixes`} />
        <Tile label="Done fixes verified" value={pct(s.verificationRate)} tone={s.verificationRate < 0.5 ? 'warning' : 'success'} note="Merged, released and checked in production" />
      </div>

      <section className="card">
        <h2>Where every fix stands</h2>
        <div className="stagebar" role="img" aria-label={RISK_ORDER.map((k) => `${STAGE_LABEL[k]} ${s.actionsByStage[k]}`).join(', ')}>
          {RISK_ORDER.filter((k) => s.actionsByStage[k] > 0).map((k) => (
            <span key={k} className={`seg tone-${STAGE_TONE[k]}`} style={{ flexGrow: s.actionsByStage[k] }} title={`${STAGE_LABEL[k]}: ${s.actionsByStage[k]}`} />
          ))}
        </div>
        <ul className="legend">
          {RISK_ORDER.map((k) => (
            <li key={k}>
              <span className={`swatch tone-${STAGE_TONE[k]}`} /> {STAGE_LABEL[k]} <strong>{s.actionsByStage[k]}</strong>
            </li>
          ))}
        </ul>
      </section>

      <div className="two-col">
        <section className="card grow">
          <div className="section-head">
            <h2>{onlyRisky ? 'Fixes at risk' : 'All postmortem fixes'}</h2>
            <div className="filters">
              <label>
                <input type="checkbox" checked={onlyRisky} onChange={(e) => setOnlyRisky(e.target.checked)} /> Only at risk
              </label>
              <select value={service} onChange={(e) => setService(e.target.value)} aria-label="Service">
                <option value="">All services</option>
                {services.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
          </div>
          {actions.error ? (
            <ErrorBox error={actions.error} onRetry={actions.reload} />
          ) : actions.loading && !actions.data ? (
            <Spinner />
          ) : actions.data!.length === 0 ? (
            <p className="muted">Nothing here. Every matching fix is further up the ladder.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Fix</th>
                  <th>From</th>
                  <th>Stage</th>
                  <th>Why</th>
                  <th>Owner</th>
                  <th>Due</th>
                </tr>
              </thead>
              <tbody>
                {actions.data!.map((a) => (
                  <tr key={a.key}>
                    <td>
                      <Link href={a.url} className="key">{a.key}</Link>
                      <div className="cell-title">{a.title}</div>
                    </td>
                    <td><span className="key">{a.incidentKey}</span></td>
                    <td><StageBadge stage={a.stage} /></td>
                    <td className="why">{a.evidence[a.evidence.length - 1]?.detail}</td>
                    <td className="nowrap">{a.ownerName ?? 'Unassigned'}</td>
                    <td className="nowrap">{shortDate(a.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <aside className="side">
          <section className="card">
            <h2>Services that recur</h2>
            {s.topRecurringServices.length === 0 ? (
              <p className="muted">No recurrences yet.</p>
            ) : (
              <ol className="ranks">
                {s.topRecurringServices.map((t) => (
                  <li key={t.service}>
                    <span>{t.service}</span>
                    <strong>{t.count}</strong>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className="card">
            <h2>Recent incidents</h2>
            {incidents.error ? (
              <ErrorBox error={incidents.error} />
            ) : (
              <ul className="incidents">
                {(incidents.data ?? []).slice(0, 8).map((i) => (
                  <li key={i.key}>
                    <div>
                      <Link href={i.url} className="key">{i.key}</Link> {i.summary}
                      <div className="muted small">{i.services.join(', ')} · {shortDate(i.occurredAt)}</div>
                    </div>
                    {i.matchCount > 0 && <span className="badge tone-warning">Recurs</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className={`tile ${tone ? `tile-${tone}` : ''}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {note && <div className="tile-note">{note}</div>}
    </div>
  );
}
