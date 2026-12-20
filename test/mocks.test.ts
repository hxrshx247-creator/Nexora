import { describe, expect, it } from 'vitest';
import { createMockBackend } from '../src/frontend/mocks';
import type { IncidentView } from '../src/shared/types';

describe('UI mocks', () => {
  it('serve the demo incident view in the contract shape', async () => {
    const invoke = createMockBackend();
    const r = await invoke<IncidentView>('getIncidentView', { issueKey: 'INC-7' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.matches.map((m) => [m.pastIncidentKey, m.score])).toEqual([['INC-3', 0.9]]);
    expect(r.data.matches[0]!.pastActions.map((a) => a.stage)).toEqual(['CLOSED_NO_EVIDENCE', 'OVERDUE']);
  });
  it('return NOT_CONFIGURED before setup', async () => {
    const invoke = createMockBackend({ configured: false });
    const r = await invoke('getDashboardStats');
    expect(r).toMatchObject({ ok: false, error: { code: 'NOT_CONFIGURED' } });
  });
  it('serve the add-on resolvers the screens use', async () => {
    const invoke = createMockBackend();
    const trends: any = await invoke('getTrends', { months: 6 });
    expect(trends.ok && trends.data.months).toHaveLength(6);
    const drafts: any = await invoke('draftActionItems', { issueKey: 'INC-7' });
    expect(drafts.ok && drafts.data.length).toBeGreaterThan(0);
    const made: any = await invoke('createActionItems', { issueKey: 'INC-7', drafts: drafts.data.slice(0, 2) });
    expect(made.ok && made.data.map((a: any) => a.stage)).toEqual(['OPEN', 'OPEN']);
    const digest: any = await invoke('publishDigest');
    expect(digest.ok && digest.data.title).toMatch(/^Nexora reliability digest/);
    const none: any = await invoke('listActionItems', { ineffective: true });
    expect(none.ok && none.data).toEqual([]);
  });
});
