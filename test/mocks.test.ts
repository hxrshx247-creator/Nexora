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
});
