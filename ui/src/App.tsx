import { useEffect, useState } from 'react';
import { getViewContext, isMock, type ViewContext } from './api';
import { ErrorBox, Spinner } from './components';
import { Panel } from './Panel';
import { Dashboard } from './Dashboard';
import { Settings } from './Settings';

export function App() {
  const [ctx, setCtx] = useState<ViewContext>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    getViewContext().then(setCtx, setError);
  }, []);

  if (error) return <ErrorBox error={error} />;
  if (!ctx) return <Spinner />;
  return (
    <>
      {isMock && <MockBar current={ctx.moduleKey} />}
      {ctx.moduleKey === 'nexora-dashboard' ? (
        <Dashboard />
      ) : ctx.moduleKey === 'nexora-settings' ? (
        <Settings />
      ) : ctx.issueKey ? (
        <Panel issueKey={ctx.issueKey} siteUrl={ctx.siteUrl} />
      ) : (
        <ErrorBox error={new Error('Open this panel from an issue.')} />
      )}
    </>
  );
}

function MockBar({ current }: { current: string }) {
  const q = new URLSearchParams(location.search);
  const link = (view: string, extra = '') => `?view=${view}${extra}`;
  return (
    <nav className="mockbar">
      <strong>Mock data</strong>
      <a href={link('panel', '&issue=INC-7')} aria-current={current === 'nexora-incident-panel' && q.get('issue') !== 'INC-2'}>Panel: INC-7</a>
      <a href={link('panel', '&issue=INC-2')}>Panel: no match</a>
      <a href={link('dashboard')} aria-current={current === 'nexora-dashboard'}>Dashboard</a>
      <a href={link('settings')} aria-current={current === 'nexora-settings'}>Settings</a>
      <a href={link('settings', '&configured=no')}>Settings (first run)</a>
    </nav>
  );
}
