import { describe, expect, it } from 'vitest';
import { SEED_ACTIONS } from '../src/shared/seed-data';
import { computeLadder } from '../src/backend/services/ladder';
import { NOW, seedActions } from './helpers';

describe('evidence ladder', () => {
  it.each(SEED_ACTIONS.map((s) => [s.key, s.expectedStage] as const))('%s lands on %s', (key, stage) => {
    expect(seedActions().find((a) => a.key === key)!.stage).toBe(stage);
  });

  it('covers every stage at least once', () => {
    expect(new Set(seedActions().map((a) => a.stage)).size).toBe(6);
  });

  it('writes human evidence sentences', () => {
    const a41 = seedActions().find((a) => a.key === 'ENG-41')!;
    expect(a41.evidence.map((e) => e.detail)).toEqual(['Marked Done in Jira', 'No PR linked to this issue']);
    const a42 = seedActions().find((a) => a.key === 'ENG-42')!;
    expect(a42.evidence[0]!.detail).toBe('To Do in Jira and overdue since 2 Dec');
    const a47 = seedActions().find((a) => a.key === 'ENG-47')!;
    expect(a47.evidence[1]!.detail).toMatch(/is still open/);
    const a31 = seedActions().find((a) => a.key === 'ENG-31')!;
    expect(a31.evidence.map((e) => e.kind)).toEqual(['jira_status', 'pr', 'release', 'verification_label']);
    expect(a31.evidence[1]!.detail).toBe('PR #100 merged on 4 Mar');
  });

  it('a due date of today is not overdue', () => {
    const r = computeLadder({ key: 'X-1', isDone: false, jiraStatus: 'To Do', dueDate: NOW.slice(0, 10), labels: [], prs: [], url: '' }, NOW);
    expect(r.stage).toBe('OPEN');
  });
});
