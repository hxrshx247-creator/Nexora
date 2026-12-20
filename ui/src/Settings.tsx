import { useEffect, useState } from 'react';
import type { AppConfig } from '../../src/shared/types';
import { DEFAULT_CONFIG } from '../../src/shared/types';
import { call } from './api';
import { ErrorBox, Spinner, useLoad } from './components';

type Field = { key: keyof AppConfig; label: string; help: string };
const FIELDS: Field[] = [
  { key: 'incidentProjectKey', label: 'Incident project key', help: 'The Jira project where incidents are filed, for example INC.' },
  { key: 'actionProjectKey', label: 'Action item project key', help: 'The Jira project that holds postmortem fixes, for example ENG.' },
  { key: 'postmortemSpaceKey', label: 'Postmortem space key', help: 'The Confluence space with your postmortem pages, for example SRE.' },
  { key: 'postmortemLabel', label: 'Postmortem page label', help: 'Only pages with this label are read as postmortems.' },
  { key: 'actionLabel', label: 'Action item label', help: 'Fixes with this label are tracked even before a postmortem links them.' },
  { key: 'prRepo', label: 'GitHub repository', help: 'owner/repo of the code the fixes land in. PRs linked from other repos are still checked.' },
];

export function Settings() {
  const loaded = useLoad(() => call<AppConfig | null>('getConfig'));
  const [form, setForm] = useState<AppConfig>(DEFAULT_CONFIG);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<unknown>();
  const [message, setMessage] = useState<string | null>(null);
  // Free-text forms of the two escalation lists, parsed on save.
  const [escalateTo, setEscalateTo] = useState('');
  const [escalateBySvc, setEscalateBySvc] = useState('');
  // Every hook sits above the early returns below, or React throws when loading finishes.
  const [demo, setDemo] = useState<{ busy: boolean; lines: string[]; done?: boolean }>({ busy: false, lines: [] });

  useEffect(() => {
    if (!loaded.data) return;
    setForm({ ...DEFAULT_CONFIG, ...loaded.data });
    setEscalateTo((loaded.data.escalationAccountIds ?? []).join(', '));
    setEscalateBySvc(
      Object.entries(loaded.data.escalationByService ?? {})
        .map(([svc, ids]) => `${svc}: ${ids.join(', ')}`)
        .join('\n'),
    );
  }, [loaded.data]);

  if (loaded.loading && !loaded.data) return <Spinner label="Loading settings" />;
  if (loaded.error) return <ErrorBox error={loaded.error} onRetry={loaded.reload} />;
  const configured = !!loaded.data;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(undefined);
    setMessage(null);
    try {
      const saved = await call<AppConfig>('saveConfig', {
        ...form,
        escalationAccountIds: splitIds(escalateTo),
        escalationByService: parseByService(escalateBySvc),
      });
      loaded.set(saved);
      setMessage(configured ? 'Settings saved.' : 'Settings saved. Press Sync now to load your existing incidents and postmortems.');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  async function loadDemo() {
    setDemo({ busy: true, lines: [] });
    setError(undefined);
    setMessage(null);
    try {
      // The backend works in steps that fit the Forge time limit; keep calling until it is done.
      for (let i = 0; i < 20; i++) {
        const p = await call<{ done: boolean; created: string[]; counts: { fixes: number; incidents: number; pages: number } }>('loadDemoData');
        setDemo((d) => ({ ...d, lines: [...d.lines, ...p.created] }));
        if (p.done) break;
      }
      const r = await call<{ incidents: number; postmortems: number; actions: number }>('syncAll');
      setDemo((d) => ({ ...d, busy: false, done: true }));
      setMessage(
        `Demo ready: ${r.incidents} incidents, ${r.postmortems} postmortems and ${r.actions} fixes. Now create the demo incident: "Checkout requests timing out at peak", component payments-api, labels timeout and db-pool.`,
      );
    } catch (err) {
      setDemo((d) => ({ ...d, busy: false }));
      setError(err);
    }
  }

  async function sync() {
    setSyncing(true);
    setError(undefined);
    setMessage(null);
    try {
      const r = await call<{ incidents: number; postmortems: number; actions: number }>('syncAll');
      setMessage(`Synced ${r.incidents} incidents, ${r.postmortems} postmortems and ${r.actions} fixes.`);
    } catch (err) {
      setError(err);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="settings">
      <header className="page-head">
        <div>
          <h1>Nexora settings</h1>
          <p className="muted">Tell Nexora where your incidents, fixes and postmortems live.</p>
        </div>
      </header>
      {!configured && (
        <p className="notice tone-info">Nexora is not set up yet. Check these values, save, then press Sync now.</p>
      )}
      <form className="card form" onSubmit={save}>
        {FIELDS.map((f) => (
          <label key={f.key} className="field">
            <span className="field-label">{f.label}</span>
            <input
              value={String(form[f.key] ?? '')}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              required={f.key !== 'prRepo'}
              placeholder={f.key === 'prRepo' ? 'owner/repo' : undefined}
            />
            <span className="field-help">{f.help}</span>
          </label>
        ))}
        <label className="field">
          <span className="field-label">
            Match threshold <strong>{form.matchThreshold.toFixed(2)}</strong>
          </span>
          <input
            type="range"
            min={0.3}
            max={0.9}
            step={0.05}
            value={form.matchThreshold}
            onChange={(e) => setForm({ ...form, matchThreshold: Number(e.target.value) })}
          />
          <span className="field-help">
            Past incidents scoring at least this much are shown and alerted. A shared service alone scores 0.45, so 0.5 needs a
            shared symptom or similar wording too.
          </span>
        </label>
        <fieldset className="form-section">
          <h2>Evidence and matching</h2>
          <label className="field">
            <span className="field-label">Deployment environment</span>
            <input value={form.deploymentEnvironment ?? ''} onChange={(e) => setForm({ ...form, deploymentEnvironment: e.target.value })} placeholder="production" />
            <span className="field-help">
              A merged fix counts as Released once a successful GitHub deployment to this environment contains it, even without a
              Jira release. The GitHub token needs Deployments and Contents read access.
            </span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={!!form.semanticMatching}
              onChange={(e) =>
                setForm({
                  ...form,
                  semanticMatching: e.target.checked,
                  matchThreshold: e.target.checked ? Math.max(form.matchThreshold, 0.55) : form.matchThreshold,
                })
              }
            />
            <span>
              <strong>Smarter text matching</strong>
              <span className="field-help"> Understands word forms and incident synonyms (db, database, postgres). It scores wording higher, so the threshold moves to 0.55.</span>
            </span>
          </label>
        </fieldset>

        <fieldset className="form-section">
          <h2>Follow-up</h2>
          <label className="field">
            <span className="field-label">Escalate after (days)</span>
            <input
              type="number"
              min={1}
              max={90}
              value={form.escalationDays ?? 7}
              onChange={(e) => setForm({ ...form, escalationDays: Math.round(Number(e.target.value)) })}
              style={{ maxWidth: 120 }}
            />
            <span className="field-help">Owners are nudged first. A fix still overdue or closed without evidence this many days later is escalated once.</span>
          </label>
          <label className="field">
            <span className="field-label">Escalate to</span>
            <input className="mono" value={escalateTo} onChange={(e) => setEscalateTo(e.target.value)} placeholder="Atlassian account ids, comma separated" />
            <span className="field-help">Usually engineering managers. Find an account id in the person's Jira profile URL.</span>
          </label>
          <label className="field">
            <span className="field-label">Escalate per service (optional)</span>
            <textarea className="mono" rows={3} value={escalateBySvc} onChange={(e) => setEscalateBySvc(e.target.value)} placeholder={'payments-api: 5b10ac8d82e05b22cc7d4ef5\nauth-service: 5b10a2844c20165700ede21g'} />
            <span className="field-help">One line per service. These people are used instead of the list above for that service.</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={form.digestEnabled !== false} onChange={(e) => setForm({ ...form, digestEnabled: e.target.checked })} />
            <span>
              <strong>Weekly reliability digest</strong>
              <span className="field-help"> Each week, a page in the postmortem space lists new recurrences, fixes at risk and fixes that did not hold.</span>
            </span>
          </label>
        </fieldset>

        {error ? <ErrorBox error={error} /> : null}
        {message && <p className="notice tone-success" role="status">{message}</p>}
        <div className="form-actions">
          <button className="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={sync} disabled={!configured || syncing}>
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <span className="muted small">Sync reads every incident and postmortem again. It can take a minute.</span>
        </div>
      </form>

      {configured && (
        <section className="card form demo-card">
          <div>
            <h2>Try it with demo data</h2>
            <p className="muted small">
              Creates the ShopLine story in the projects and space above: 11 postmortem fixes in {form.actionProjectKey}, 6 past
              incidents in {form.incidentProjectKey} and 6 postmortem pages in {form.postmortemSpaceKey}. Use a test site. Running it
              again only adds what is missing.
            </p>
          </div>
          <div className="form-actions">
            <button type="button" onClick={loadDemo} disabled={demo.busy || saving || syncing}>
              {demo.busy ? 'Loading demo data…' : demo.done ? 'Load demo data again' : 'Load demo data'}
            </button>
          </div>
          {demo.lines.length > 0 && (
            <ul className="demo-log muted small" aria-live="polite">
              {demo.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

const splitIds = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

/** "payments-api: id1, id2" lines into { 'payments-api': ['id1', 'id2'] }. */
function parseByService(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const line of text.split('\n')) {
    const i = line.indexOf(':');
    if (i < 1) continue;
    const ids = splitIds(line.slice(i + 1));
    if (ids.length) out[line.slice(0, i).trim().toLowerCase()] = ids;
  }
  return out;
}
