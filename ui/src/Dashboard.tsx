import { useMemo, useState } from 'react';
import type { ActionItem, DashboardStats, DigestResult, IncidentRow, LadderStage, Trends } from '../../src/shared/types';
import { RISK_ORDER } from '../../src/shared/types';
import { call } from './api';
import { ErrorBox, Link, Spinner, StageBadge, useLoad } from './components';
import { STAGE_LABEL, STAGE_TONE, pct, shortDate } from './format';
import { RecurrenceStrip } from './trace';

const RISKY: LadderStage[] = ['CLOSED_NO_EVIDENCE', 'OVERDUE', 'OPEN'];

export function Dashboard() {
  const [service, setService] = useState('');
  const [show, setShow] = useState<'risky' | 'ineffective' | 'all'>('risky');
  const stats = useLoad(() => call<DashboardStats>('getDashboardStats'));
  const incidents = useLoad(() => call<IncidentRow[]>('listIncidents', { limit: 50 }));
  const trends = useLoad(() => call<Trends>('getTrends', { months: 6 }));
  const actions = useLoad(
    () =>
      call<ActionItem[]>('listActionItems', {
        stage: show === 'risky' ? RISKY : undefined,
        ineffective: show === 'ineffective' || undefined,
        service: service || undefined,
      }),
    [service, show],
  );
  const [digest, setDigest] = useState<{ busy: boolean; result?: DigestResult | null; error?: unknown }>({ busy: false });

  async function publishDigest() {
    setDigest({ busy: true });
    try {
      setDigest({ busy: false, result: await call<DigestResult | null>('publishDigest') });
    } catch (error) {
      setDigest({ busy: false, error });
    }
  }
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
        <button onClick={publishDigest} disabled={digest.busy} title="Writes this week's reliability digest page in the postmortem space">
          {digest.busy ? 'Publishing…' : 'Publish weekly digest'}
        </button>
      </header>
      {digest.error ? <ErrorBox error={digest.error} /> : null}
      {digest.result && (
        <p className="notice tone-success" role="status">
          Digest {digest.result.created ? 'published' : 'updated'}: <Link href={digest.result.url}>{digest.result.title}</Link>
        </p>
      )}

      <div className="tiles">
        <Tile label="Incidents tracked" value={String(s.incidentCount)} />
        <Tile label="Possible recurrences" value={String(s.recurrenceCount)} tone={s.recurrenceCount ? 'warning' : undefined} />
        <Tile label="Fixes needing attention" value={String(flagged)} tone={flagged ? 'danger' : 'success'} note="Overdue, or closed without evidence" />
        <Tile label="Fixes marked done" value={pct(s.completionRate)} note={`of ${totalActions} postmortem fixes`} />
        <Tile label="Done fixes verified" value={pct(s.verificationRate)} tone={s.verificationRate < 0.5 ? 'warning' : 'success'} note="Merged, released and checked in production" />
        <Tile label="Fixes that did not hold" value={String(s.ineffectiveFixCount ?? 0)} tone={s.ineffectiveFixCount ? 'danger' : undefined} note="Verified, yet the failure came back" />
      </div>

      {incidents.data && <RecurrenceStrip rows={incidents.data} />}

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
            <h2>{show === 'risky' ? 'Fixes at risk' : show === 'ineffective' ? 'Fixes that did not hold' : 'All postmortem fixes'}</h2>
            <div className="filters">
              <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Which fixes">
                <option value="risky">At risk</option>
                <option value="ineffective">Did not hold</option>
                <option value="all">All fixes</option>
              </select>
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
            <p className="muted">
              {show === 'ineffective' ? 'No verified fix has seen its failure come back.' : 'Nothing here. Every matching fix is further up the ladder.'}
            </p>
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
          <TrendsCard trends={trends} />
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

      <ScorecardCard trends={trends} />
    </div>
  );
}

type Loaded<T> = { data?: T; error?: unknown; loading: boolean; reload: () => void };

/** Add-on 8: incidents and recurrences for the last six months, as labelled numbers with a bar for scale. */
function TrendsCard({ trends }: { trends: Loaded<Trends> }) {
  const t = trends.data;
  const top = Math.max(1, ...(t?.months.map((m) => m.incidents) ?? [1]));
  return (
    <section className="card">
      <h2>Last six months</h2>
      {trends.error ? (
        <ErrorBox error={trends.error} onRetry={trends.reload} />
      ) : !t ? (
        <Spinner />
      ) : (
        <>
          <p className="muted small">{pct(t.recurrenceRate)} of incidents matched an earlier one.</p>
          <ul className="months">
            {t.months.map((m) => (
              <li key={m.month}>
                <span className="month">{monthLabel(m.month)}</span>
                <span className="bar" aria-hidden>
                  <span className="bar-all" style={{ width: `${(m.incidents / top) * 100}%` }} />
                  <span className="bar-recur" style={{ width: `${(m.recurrences / top) * 100}%` }} />
                </span>
                <span className="nums">
                  {m.incidents} <span className="muted">incident{m.incidents === 1 ? '' : 's'}</span>
                  {m.recurrences > 0 && <span className="recur"> · {m.recurrences} recurred</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Add-on 8: one row per service. */
function ScorecardCard({ trends }: { trends: Loaded<Trends> }) {
  const rows = trends.data?.services ?? [];
  if (!trends.data || rows.length === 0) return null;
  return (
    <section className="card">
      <h2>Service scorecards</h2>
      <table className="table">
        <thead>
          <tr>
            <th>Service</th>
            <th className="num">Incidents</th>
            <th className="num">Recurred</th>
            <th className="num">Fixes done</th>
            <th className="num">On time</th>
            <th className="num">Verified</th>
            <th className="num">At risk</th>
            <th className="num">Did not hold</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.service}>
              <td><strong>{r.service}</strong></td>
              <td className="num">{r.incidents}</td>
              <td className="num">{r.recurrences}</td>
              <td className="num">{pct(r.completionRate)}</td>
              <td className="num">{r.onTimeRate === null ? '—' : pct(r.onTimeRate)}</td>
              <td className="num">{pct(r.verificationRate)}</td>
              <td className={`num ${r.atRisk ? 'flag-danger' : ''}`}>{r.atRisk}</td>
              <td className={`num ${r.ineffectiveFixes ? 'flag-danger' : ''}`}>{r.ineffectiveFixes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className={`tile ${tone ? `tile-${tone}` : ''}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {note && <div className="tile-note">{note}</div>}
    </div>
  );
}
