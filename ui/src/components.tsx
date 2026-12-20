import { useEffect, useState, type ReactNode } from 'react';
import type { ActionItem, LadderStage } from '../../src/shared/types';
import { ApiError, openLink } from './api';
import { STAGE_LABEL, STAGE_TONE, ladderLevel, shortDate } from './format';

export function Link({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className} onClick={(e) => openLink(href, e)}>
      {children}
    </a>
  );
}

export function StageBadge({ stage }: { stage: LadderStage }) {
  return <span className={`badge tone-${STAGE_TONE[stage]}`}>{STAGE_LABEL[stage]}</span>;
}

const STEPS = ['Open', 'Done', 'Merged', 'Released', 'Verified'];

/** The evidence ladder as five steps. The rail is solid while evidence holds and frays where a red flag stops it. */
export function Ladder({ stage }: { stage: LadderStage }) {
  const level = ladderLevel(stage);
  const tone = STAGE_TONE[stage];
  return (
    <ol className={`ladder${level < 4 && (tone === 'danger' || tone === 'warning') ? ` fray-${tone}` : ''}`} aria-label={`Evidence ladder: ${STAGE_LABEL[stage]}`}>
      {STEPS.map((s, i) => (
        <li key={s} className={i < level ? 'reached' : i === level ? `current tone-${tone}` : 'todo'}>
          <span className="dot" />
          <span className="step">{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function ActionCard({ a, onRefresh, busy }: { a: ActionItem; onRefresh?: () => void; busy?: boolean }) {
  return (
    <div className={`action tone-edge-${STAGE_TONE[a.stage]}`}>
      <div className="action-head">
        <div>
          <Link href={a.url} className="key">{a.key}</Link> <span className="title">{a.title}</span>
        </div>
        <StageBadge stage={a.stage} />
      </div>
      <Ladder stage={a.stage} />
      <ul className="evidence">
        {a.evidence.map((e, i) => (
          <li key={i} className={e.ok ? 'ok' : 'gap'}>
            <span aria-hidden className="mark">{e.ok ? '✓' : '!'}</span>
            {e.url ? <Link href={e.url}>{e.detail}</Link> : e.detail}
          </li>
        ))}
      </ul>
      <div className="meta">
        <span>Owner: {a.ownerName ?? 'Unassigned'}</span>
        <span>Due: {shortDate(a.dueDate)}</span>
        {onRefresh && (
          <button className="link-button" onClick={onRefresh} disabled={busy}>
            {busy ? 'Checking…' : 'Check again'}
          </button>
        )}
      </div>
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="spinner" role="status">
      <span className="spin" aria-hidden /> {label}…
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : new ApiError('UPSTREAM_ERROR', String(error));
  const hint =
    e.code === 'NOT_CONFIGURED'
      ? 'An admin needs to fill in Nexora settings (Jira settings → Apps → Nexora settings).'
      : e.code === 'UPSTREAM_ERROR'
        ? 'Jira, Confluence or GitHub did not answer. Try again in a moment.'
        : undefined;
  return (
    <div className="notice tone-danger" role="alert">
      <strong>{e.code === 'NOT_CONFIGURED' ? 'Nexora is not set up yet' : 'Something went wrong'}</strong>
      <p>{e.message}</p>
      {hint && <p className="muted">{hint}</p>}
      {onRetry && <button onClick={onRetry}>Try again</button>}
    </div>
  );
}

/** Runs an async loader and tracks loading, error and data. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    load().then(
      (data) => live && setState({ data, loading: false }),
      (error) => live && setState({ error, loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1), set: (data: T) => setState({ data, loading: false }) };
}
