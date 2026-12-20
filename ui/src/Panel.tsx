import { useState } from 'react';
import type { ActionItem, DraftActionItem, IncidentView, MatchWithActions, RecurrenceMatch } from '../../src/shared/types';
import { call } from './api';
import { ActionCard, ErrorBox, Link, Spinner, useLoad } from './components';
import { ago } from './format';
import { RecurrenceArc, RecursGlyph } from './trace';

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
        <MatchCard key={m.pastIncidentKey} initial={m} newAt={view.data?.incident.occurredAt} siteUrl={siteUrl} onChanged={view.reload} />
      ))}
      {dismissed > 0 && <p className="muted small">{dismissed} match{dismissed > 1 ? 'es' : ''} marked not related.</p>}
      {!notIngested && view.data && <DraftsCard issueKey={issueKey} onCreated={view.reload} />}
    </div>
  );
}

function MatchCard({ initial, newAt, siteUrl, onChanged }: { initial: MatchWithActions; newAt?: string; siteUrl: string; onChanged: () => void }) {
  const [m, setM] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null);
  const unresolved = m.pastActions.filter((a) => m.unresolvedActionKeys.includes(a.key));
  const didNotHold = m.pastActions.filter((a) => m.ineffectiveFixKeys?.includes(a.key));
  const resolved = m.pastActions.filter((a) => !m.unresolvedActionKeys.includes(a.key) && !didNotHold.includes(a));
  const somethingToSay = unresolved.length > 0 || didNotHold.length > 0;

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
          <div className="eyebrow"><RecursGlyph size={12} /> Possible recurrence of</div>
          <h2>
            <Link href={`${siteUrl.replace(/\/$/, '')}/browse/${m.pastIncidentKey}`} className="key">{m.pastIncidentKey}</Link> {m.pastSummary}
          </h2>
        </div>
        <div className="score" title="Match score from 0 to 1">
          <span className="score-num">{m.score.toFixed(2)}</span>
          <span className="score-label">match</span>
        </div>
      </div>

      <RecurrenceArc pastKey={m.pastIncidentKey} pastAt={m.pastOccurredAt} newKey={m.newIncidentKey} newAt={newAt} score={m.score} />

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
      ) : didNotHold.length ? null : m.pastActions.length ? (
        <p className="notice tone-success">Every fix from that incident is verified, so this may be a new cause.</p>
      ) : (
        <p className="notice tone-info">That incident has no tracked fixes, so this may be a new cause.</p>
      )}
      {didNotHold.length > 0 && (
        <>
          <h3>
            {didNotHold.length} verified fix{didNotHold.length > 1 ? 'es' : ''} did not hold
          </h3>
          <p className="notice tone-danger">
            {didNotHold.length > 1 ? 'These fixes were' : 'This fix was'} verified, yet the failure looks like it came back, so the fix itself is in question.
          </p>
          {didNotHold.map((a) => (
            <ActionCard key={a.key} a={a} onRefresh={() => refresh(a)} busy={busy === a.key} />
          ))}
        </>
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
        {somethingToSay && (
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

/** Add-on 9: fixes suggested from the root cause. Nothing is created until an engineer picks and approves them. */
function DraftsCard({ issueKey, onCreated }: { issueKey: string; onCreated: () => void }) {
  const [drafts, setDrafts] = useState<(DraftActionItem & { pick: boolean })[] | null>(null);
  const [busy, setBusy] = useState<'load' | 'create' | null>(null);
  const [error, setError] = useState<unknown>();
  const [created, setCreated] = useState<ActionItem[]>([]);

  async function load() {
    setBusy('load');
    setError(undefined);
    try {
      const d = await call<DraftActionItem[]>('draftActionItems', { issueKey });
      setDrafts(d.map((x) => ({ ...x, pick: true })));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  async function create() {
    const picked = (drafts ?? []).filter((d) => d.pick && d.title.trim());
    if (!picked.length) return;
    setBusy('create');
    setError(undefined);
    try {
      const made = await call<ActionItem[]>('createActionItems', {
        issueKey,
        drafts: picked.map(({ pick: _pick, ...d }) => ({ ...d, title: d.title.trim() })),
      });
      setCreated(made);
      setDrafts(null);
      onCreated();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  const edit = (i: number, patch: Partial<DraftActionItem & { pick: boolean }>) =>
    setDrafts((ds) => ds!.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const picked = drafts?.filter((d) => d.pick).length ?? 0;

  return (
    <section className="card drafts">
      <div className="section-head">
        <div>
          <h2>Suggested fixes</h2>
          <p className="muted small">Drafted from this incident's root cause. Nothing is created until you approve.</p>
        </div>
        {!drafts && (
          <button onClick={load} disabled={!!busy}>
            {busy === 'load' ? 'Drafting…' : created.length ? 'Suggest more' : 'Suggest fixes'}
          </button>
        )}
      </div>
      {created.length > 0 && (
        <p className="notice tone-success" role="status">
          Created {created.map((a, i) => (
            <span key={a.key}>
              {i > 0 && ', '}
              <Link href={a.url} className="key">{a.key}</Link>
            </span>
          ))}
          . Nexora now tracks {created.length > 1 ? 'them' : 'it'} on the evidence ladder.
        </p>
      )}
      {drafts && drafts.length === 0 && <p className="muted">No suggestions: the existing fixes already cover the root cause.</p>}
      {drafts && drafts.length > 0 && (
        <>
          <ul className="draft-list">
            {drafts.map((d, i) => (
              <li key={i} className={d.pick ? '' : 'off'}>
                <input type="checkbox" checked={d.pick} onChange={(e) => edit(i, { pick: e.target.checked })} aria-label={`Include ${d.title}`} />
                <div className="draft-body">
                  <input className="draft-title" value={d.title} onChange={(e) => edit(i, { title: e.target.value })} aria-label="Fix title" />
                  <div className="muted small">
                    {d.why} · Owner: {d.suggestedOwnerName ?? 'unassigned'} · Due in{' '}
                    <input
                      className="draft-days"
                      type="number"
                      min={1}
                      max={365}
                      value={d.dueInDays}
                      onChange={(e) => edit(i, { dueInDays: Math.min(365, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
                      aria-label="Due in days"
                    />{' '}
                    days
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="form-actions">
            <button className="primary" onClick={create} disabled={!!busy || picked === 0}>
              {busy === 'create' ? 'Creating…' : `Create ${picked} fix${picked === 1 ? '' : 'es'} in Jira`}
            </button>
            <button className="subtle" onClick={() => setDrafts(null)} disabled={!!busy}>Cancel</button>
          </div>
        </>
      )}
      {error ? <ErrorBox error={error} /> : null}
    </section>
  );
}
