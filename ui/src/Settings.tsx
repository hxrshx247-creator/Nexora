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

  useEffect(() => {
    if (loaded.data) setForm(loaded.data);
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
      const saved = await call<AppConfig>('saveConfig', { ...form });
      loaded.set(saved);
      setMessage(configured ? 'Settings saved.' : 'Settings saved. Press Sync now to load your existing incidents and postmortems.');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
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
    </div>
  );
}
