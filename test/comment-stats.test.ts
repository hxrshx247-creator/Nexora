import { describe, expect, it } from 'vitest';
import { findMatches } from '../src/backend/services/matcher';
import { recurrenceCommentAdf, recurrenceCommentText, nudgeCommentAdf } from '../src/backend/services/comment';
import { computeStatsFrom, sortByRisk } from '../src/backend/services/stats';
import { demoIncident, NOW, seedActions, seedIncidents } from './helpers';

const actions = seedActions();
const stageOf = (k: string) => actions.find((a) => a.key === k)?.stage;
const match = findMatches(demoIncident(), seedIncidents(), { threshold: 0.5, now: NOW, actionStage: stageOf })[0]!;

describe('recurrence comment', () => {
  it('reads like the contract example', () => {
    expect(recurrenceCommentText(match, actions)).toBe(
      [
        `Possible recurrence of INC-3 "Checkout timeouts — DB pool exhausted" (match ${match.score.toFixed(2)})`,
        'Why: Same service: payments-api · Shared symptoms: timeout, db-pool · Similar wording in summary and root cause',
        'Fixes from that incident that are not verified:',
        'ENG-41 Raise pool limit and add saturation alert — Done in Jira, but no merged PR (@Priya)',
        'ENG-42 Add load test for checkout — Overdue since 2 Dec (@Priya)',
      ].join('\n'),
    );
  });
  it('mentions owners in the ADF version', () => {
    const json = JSON.stringify(recurrenceCommentAdf(match, seedIncidents()[2], actions));
    expect(json.match(/"type":"mention"/g)).toHaveLength(2);
    expect(json).toContain('"type":"bulletList"');
  });
  it('nudge comment explains a missing PR', () => {
    expect(JSON.stringify(nudgeCommentAdf(actions.find((a) => a.key === 'ENG-41')!))).toContain('no merged PR is linked');
  });
});

describe('dashboard stats', () => {
  it('counts stages and rates', () => {
    const s = computeStatsFrom([...seedIncidents(), demoIncident()], actions, [match]);
    expect(s.incidentCount).toBe(7);
    expect(s.recurrenceCount).toBe(1);
    expect(s.actionsByStage).toEqual({ OPEN: 2, OVERDUE: 2, CLOSED_NO_EVIDENCE: 2, MERGED: 1, RELEASED: 1, VERIFIED: 3 });
    expect(s.completionRate).toBe(0.64); // 7 of 11 done
    expect(s.verificationRate).toBe(0.43); // 3 of 7 done are verified
    expect(s.topRecurringServices).toEqual([{ service: 'payments-api', count: 1 }]);
  });
  it('drops dismissed matches', () => {
    expect(computeStatsFrom(seedIncidents(), actions, [{ ...match, feedback: 'dismissed' }]).recurrenceCount).toBe(0);
  });
  it('sorts by risk', () => {
    expect(sortByRisk(actions).map((a) => a.stage).slice(0, 4)).toEqual(['CLOSED_NO_EVIDENCE', 'CLOSED_NO_EVIDENCE', 'OVERDUE', 'OVERDUE']);
  });
});
