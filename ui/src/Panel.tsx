import { useState } from 'react';
import type { ActionItem, IncidentView, MatchWithActions, RecurrenceMatch } from '../../src/shared/types';
import { call } from './api';
import { ActionCard, ErrorBox, Link, Spinner, useLoad } from './components';
import { ago } from './format';

export function Panel({ issueKey, siteUrl }: { issueKey: string; siteUrl: string }) {
  const view = useLoad(() => call<IncidentView>('getIncidentView', { issueKey }), [issueKey]);
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<unknown>();

  async function recheck() {
    setRechecking(true);
    setRecheckError(undefined);
    try {
      await call('runMatch', { issueKey });
      view.reload();
    } catch (e) {
      setRecheckError(e);
    } finally {
      setRechecking(false);
    }
  }

  if (view.loading && !view.data) return <Spinner label="Looking for past incidents" />;
  const notIngested = view.error && (view.error as { code?: string }).code === 'NOT_FOUND';
  if (view.error && !notIngested) return <ErrorBox error={view.error} onRetry={view.reload} />;

  const matches = view.data?.matches.filter((m) => m.feedback !== 'dismissed') ?? [];
  const dismissed = (view.data?.matches.length ?? 0) - matches.length;

  return (
    <div className="panel">
      <header className="panel-head">
        <p className="muted">
          {notIngested
            ? 'Nexora has not checked this issue yet.'
            : matches.length
              ? `${matches.length} past incident${matches.length > 1 ? 's look' : ' looks'} like this one.`
              : 'No past incident looks like this one.'}
        </p>
        <button onClick={recheck} disabled={rechecking}>
          {rechecking ? 'Checking…' : notIngested ? 'Check now' : 'Re-check'}
        </button>
      </header>
      {recheckError ? <ErrorBox error={recheckError} /> : null}
      {matches.map((m) => (
        <MatchCard key={m.pastIncidentKey} initial={m} siteUrl={siteUrl} onChanged={view.reload} />
      ))}
      {dismissed > 0 && <p className="muted small">{dismissed} match{dismissed > 1 ? 'es' : ''} marked not related.</p>}
    </div>
  );
}

function MatchCard({ initial, siteUrl, onChanged }: { initial: MatchWithActions; siteUrl: string; onChanged: () => void }) {
  const [m, setM] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null);
  const unresolved = m.pastActions.filter((a) => m.unresolvedActionKeys.includes(a.key));
  const resolved = m.pastActions.filter((a) => !m.unresolvedActionKeys.includes(a.key));

  async function run<T>(what: string, fn: () => Promise<T>) {
    setBusy(what);
    setError(undefined);
    try {
      return await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  const notify = () =>
    run('notify', async () => {
      const r = await call<{ commentUrl: string; mentioned: string[] }>('notifyOwners', {
        newIncidentKey: m.newIncidentKey,
        pastIncidentKey: m.pastIncidentKey,
      });
      setM({ ...m, alertedAt: new Date().toISOString() });
      setNotice({ text: `Comment posted, ${r.mentioned.length} owner${r.mentioned.length === 1 ? '' : 's'} mentioned.`, url: r.commentUrl });
    });

  const feedback = (f: 'confirmed' | 'dismissed') =>
    run(f, async () => {
      const r = await call<RecurrenceMatch>('setMatchFeedback', {
        newIncidentKey: m.newIncidentKey,
        pastIncidentKey: m.pastIncidentKey,
        feedback: f,
      });
      setM({ ...m, feedback: r.feedback });
      if (f === 'dismissed') onChanged();
    });

  const refresh = (a: ActionItem) =>
    run(a.key, async () => {
      const fresh = await call<ActionItem>('refreshActionItem', { actionKey: a.key });
      setM({ ...m, pastActions: m.pastActions.map((x) => (x.key === fresh.key ? fresh : x)) });
    });

  return (
    <section className="card match">
      <div className="match-head">
        <div>
          <div className="eyebrow">Possible recurrence of</div>
          <h2>
            <Link href={`${siteUrl.replace(/\/$/, '')}/browse/${m.pastIncidentKey}`} className="key">{m.pastIncidentKey}</Link> {m.pastSummary}
          </h2>
        </div>
        <div className="score" title="Match score from 0 to 1">
          <span className="score-num">{m.score.toFixed(2)}</span>
          <span className="score-label">match</span>
        </div>
      </div>

      <ul className="chips" aria-label="Why it matches">
        {m.reasons.map((r) => (
          <li key={r.factor} title={`Adds ${r.weight.toFixed(2)} to the score`}>{r.detail}</li>
        ))}
      </ul>

      {unresolved.length ? (
        <>
          <h3>
            {unresolved.length} fix{unresolved.length > 1 ? 'es' : ''} from that incident {unresolved.length > 1 ? 'are' : 'is'} not verified
          </h3>
          {unresolved.map((a) => (
            <ActionCard key={a.key} a={a} onRefresh={() => refresh(a)} busy={busy === a.key} />
          ))}
        </>
      ) : (
        <p className="notice tone-success">Every fix from that incident is verified, so this may be a new cause.</p>
      )}
      {resolved.length > 0 && (
        <details>
          <summary>{resolved.length} verified fix{resolved.length > 1 ? 'es' : ''}</summary>
          {resolved.map((a) => (
            <ActionCard key={a.key} a={a} />
          ))}
        </details>
      )}

      {error ? <ErrorBox error={error} /> : null}
      {notice && (
        <p className="notice tone-success" role="status">
          {notice.text} {notice.url && <Link href={notice.url}>View comment</Link>}
        </p>
      )}

      <footer className="match-actions">
        {unresolved.length > 0 && (
          <button className="primary" onClick={notify} disabled={!!busy}>
            {busy === 'notify' ? 'Posting…' : m.alertedAt ? 'Notify owners again' : 'Notify owners'}
          </button>
        )}
        {m.alertedAt && <span className="muted small">Owners alerted {ago(m.alertedAt)}</span>}
        <span className="spacer" />
        {m.feedback === 'confirmed' ? (
          <span className="badge tone-info">Confirmed recurrence</span>
        ) : (
          <>
            <button onClick={() => feedback('confirmed')} disabled={!!busy}>Confirm</button>
            <button className="subtle" onClick={() => feedback('dismissed')} disabled={!!busy}>Not related</button>
          </>
        )}
      </footer>
    </section>
  );
}
