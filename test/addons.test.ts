// Pure tests for the add-on features.
import { describe, expect, it } from 'vitest';
import { computeLadder, isIneffective } from '../src/backend/services/ladder';
import { daysWaiting, escalationContacts, shouldEscalate, escalationCommentAdf } from '../src/backend/services/escalation';
import { digestStorage, digestTitle, weekStart } from '../src/backend/services/digest';
import { normalizeIncident } from '../src/backend/services/sources';
import { computeTrends, lastMonths } from '../src/backend/services/trends';
import { draftActionItems } from '../src/backend/services/drafts';
import { computeStatsFrom } from '../src/backend/services/stats';
import { findMatches } from '../src/backend/services/matcher';
import { DEFAULT_CONFIG, type ActionItem } from '../src/shared/types';
import { demoIncident, NOW, seedActions, seedIncidents } from './helpers';

const done = { key: 'ENG-1', isDone: true, jiraStatus: 'Done', labels: [] as string[], url: '' };
const merged = [{ provider: 'github' as const, repo: 'a/b', number: 7, state: 'MERGED' as const, url: '' }];
const deployment = { provider: 'github' as const, repo: 'a/b', environment: 'production', sha: 'abc', deployedAt: '2026-03-05T10:00:00Z' };

describe('add-on 2: deployments count as released', () => {
  it('a production deployment without a fix version reaches RELEASED', () => {
    const r = computeLadder({ ...done, prs: merged, deployment }, NOW);
    expect(r.stage).toBe('RELEASED');
    expect(r.evidence.map((e) => e.detail)).toContain('Deployed to production on 5 Mar');
    expect(r.evidence.some((e) => e.kind === 'release')).toBe(false);
  });
  it('with neither, it stays MERGED and says why', () => {
    const r = computeLadder({ ...done, prs: merged }, NOW);
    expect(r.stage).toBe('MERGED');
    expect(r.evidence.at(-1)!.detail).toBe('No fix version or deployment found, so there is no sign it was released');
  });
  it('a deployment plus the verified label is VERIFIED', () => {
    expect(computeLadder({ ...done, labels: ['verified'], prs: merged, deployment }, NOW).stage).toBe('VERIFIED');
  });
});

describe('add-on 1: fix effectiveness', () => {
  it('a verified fix whose failure came back stays VERIFIED but is flagged', () => {
    const r = computeLadder({ ...done, labels: ['verified'], prs: merged, deployment, recurredIn: ['INC-8'] }, NOW);
    expect(r.stage).toBe('VERIFIED');
    expect(r.evidence.at(-1)).toMatchObject({ kind: 'effectiveness', ok: false });
    expect(r.evidence.at(-1)!.detail).toMatch(/INC-8 looks like the same failure/);
    expect(isIneffective({ stage: r.stage, recurredIn: ['INC-8'] })).toBe(true);
  });
  it('is counted on the dashboard', () => {
    const actions = seedActions().map((a) => (a.key === 'ENG-44' ? { ...a, recurredIn: ['INC-8'] } : a));
    expect(computeStatsFrom(seedIncidents(), actions, []).ineffectiveFixCount).toBe(1);
  });
});

describe('add-on 5: escalation', () => {
  const overdue = seedActions().find((a) => a.key === 'ENG-42')!; // due 2 Dec, NOW is 21 Dec
  const cfg = { ...DEFAULT_CONFIG, escalationAccountIds: ['acc-manager'], escalationByService: { 'payments-api': ['acc-pay-lead'] } };
  it('per-service contacts win over the general list', () => {
    expect(escalationContacts(cfg, ['payments-api'])).toEqual(['acc-pay-lead']);
    expect(escalationContacts(cfg, ['auth-service'])).toEqual(['acc-manager']);
    expect(escalationContacts(DEFAULT_CONFIG, ['x'])).toEqual([]);
  });
  it('waits escalationDays after the nudge, then escalates once', () => {
    const nudged = { ...overdue, nudgedAt: '2026-12-18T10:00:00Z' };
    expect(shouldEscalate(nudged, cfg, ['payments-api'], NOW)).toBe(false); // 3 days
    expect(shouldEscalate(nudged, cfg, ['payments-api'], '2026-12-25T10:00:00Z')).toBe(true); // 7 days
    expect(shouldEscalate({ ...nudged, escalatedAt: NOW }, cfg, ['payments-api'], '2026-12-30T10:00:00Z')).toBe(false);
  });
  it('never escalates with no contacts, or for a fix that is not risky', () => {
    expect(shouldEscalate({ ...overdue, nudgedAt: '2026-11-01T00:00:00Z' }, DEFAULT_CONFIG, [], NOW)).toBe(false);
    const open = seedActions().find((a) => a.key === 'ENG-36')!;
    expect(shouldEscalate({ ...open, nudgedAt: '2026-11-01T00:00:00Z' }, cfg, [], NOW)).toBe(false);
  });
  it('mentions the contacts and the owner', () => {
    const json = JSON.stringify(escalationCommentAdf({ ...overdue, nudgedAt: '2026-12-10T00:00:00Z' }, ['acc-pay-lead'], daysWaiting({ ...overdue, nudgedAt: '2026-12-10T00:00:00Z' }, NOW)!));
    expect(json).toContain('acc-pay-lead');
    expect(json).toContain('acc-1');
    expect(json).toContain('11 days after the owner was reminded on 10 Dec');
  });
});

describe('add-on 6: weekly digest', () => {
  it('names the week by its Monday', () => {
    expect(weekStart('2026-12-20T13:00:00Z')).toBe('2026-12-14'); // a Sunday
    expect(weekStart('2026-12-21T00:00:00Z')).toBe('2026-12-21');
    expect(digestTitle('2026-12-20T13:00:00Z')).toBe('Nexora reliability digest — week of 14 Dec 2026');
  });
  it('lists recurrences, risky fixes and stage counts in storage format', () => {
    const actions = seedActions();
    const stage = (k: string) => actions.find((a) => a.key === k)?.stage;
    const incidents = [...seedIncidents(), demoIncident()];
    const matches = findMatches(demoIncident(), incidents, { threshold: 0.5, now: NOW, actionStage: stage });
    const html = digestStorage({ now: NOW, incidents, actions, matches, stats: computeStatsFrom(incidents, actions, matches) });
    expect(html).toContain('<strong>1 new incident this week, 1 possible recurrence, and 4 postmortem fixes at risk.</strong>');
    expect(html).toContain('ENG-41, ENG-42');
    expect(html).toContain('ac:name="status"');
    expect(html).not.toContain('Verified fixes that did not hold');
  });
});

describe('add-on 7: incident sources', () => {
  it('PagerDuty incident.triggered', () => {
    const r = normalizeIncident({
      event: {
        event_type: 'incident.triggered',
        data: { id: 'Q1', title: 'Checkout latency high', service: { summary: 'Payments API' }, urgency: 'high', html_url: 'https://pd/x' },
      },
    });
    expect(r).toMatchObject({ source: 'pagerduty', externalId: 'Q1', services: ['payments-api'], severity: 'SEV2', url: 'https://pd/x' });
    expect(normalizeIncident({ event: { event_type: 'incident.resolved', data: {} } })).toBeNull();
  });
  it('Opsgenie Create, with a service tag', () => {
    const r = normalizeIncident({ action: 'Create', alert: { alertId: 'a1', message: 'DB pool saturated', tags: ['service:payments-api', 'db-pool', 'Timeout'], priority: 'P1' } });
    expect(r).toMatchObject({ source: 'opsgenie', services: ['payments-api'], symptoms: ['db-pool', 'timeout'], severity: 'SEV1' });
    expect(normalizeIncident({ action: 'Acknowledge', alert: {} })).toBeNull();
  });
  it('incident.io created', () => {
    const r = normalizeIncident({
      event_type: 'public_incident.incident_created_v2',
      'public_incident.incident_created_v2': {
        incident: {
          id: 'i9', name: 'Logins failing', summary: 'Cert expired', severity: { name: 'Critical' }, permalink: 'https://io/i9',
          custom_field_entries: [{ custom_field: { name: 'Affected services' }, values: [{ value_catalog_entry: { name: 'auth-service' } }] }],
        },
      },
    });
    expect(r).toMatchObject({ source: 'incidentio', externalId: 'i9', services: ['auth-service'], severity: 'SEV1' });
  });
  it('generic JSON', () => {
    expect(normalizeIncident({ id: 7, title: 'Push delayed', service: 'notifications-worker', tags: ['latency'], severity: 'sev3' })).toMatchObject({
      source: 'generic', externalId: '7', services: ['notifications-worker'], symptoms: ['latency'], severity: 'SEV3',
    });
    expect(normalizeIncident({ hello: 'world' })).toBeNull();
  });
});

describe('add-on 8: trends and scorecards', () => {
  it('counts by month and service', () => {
    const actions: ActionItem[] = seedActions().map((a) =>
      a.key === 'ENG-31' ? { ...a, dueDate: '2026-03-01', resolvedAt: '2026-02-20T00:00:00Z' } : a.key === 'ENG-32' ? { ...a, dueDate: '2026-03-01', resolvedAt: '2026-03-09T00:00:00Z' } : a,
    );
    const stage = (k: string) => actions.find((a) => a.key === k)?.stage;
    const incidents = [...seedIncidents(), demoIncident()];
    const matches = findMatches(demoIncident(), incidents, { threshold: 0.5, now: NOW, actionStage: stage });
    const t = computeTrends(incidents, actions, matches, NOW, 12);
    expect(lastMonths(NOW, 3)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(t.months.find((m) => m.month === '2026-12')).toEqual({ month: '2026-12', incidents: 1, recurrences: 1 });
    expect(t.months.find((m) => m.month === '2026-04')).toEqual({ month: '2026-04', incidents: 1, recurrences: 0 });
    expect(t.recurrenceRate).toBe(0.14);
    const pay = t.services.find((s) => s.service === 'payments-api')!;
    expect(pay).toMatchObject({ incidents: 3, recurrences: 1, fixes: 3, atRisk: 2, completionRate: 0.67, verificationRate: 0.5 });
    expect(t.services.find((s) => s.service === 'auth-service')!.onTimeRate).toBe(0.5);
    expect(t.services[0]!.service).toBe('payments-api');
  });
});

describe('add-on 9: draft action items', () => {
  it('drafts from the root cause, skips fixes that already exist, and suggests an owner', () => {
    const inc3 = seedIncidents()[2]!;
    const drafts = draftActionItems(inc3, seedIncidents(), seedActions());
    const titles = drafts.map((d) => d.title);
    // ENG-41 (pool limit + saturation alert) and ENG-42 (load test) already cover these two.
    expect(titles).not.toContain('Load test payments-api at 2x peak traffic');
    expect(titles).not.toContain('Alert on payments-api connection pool saturation above 80%');
    expect(titles.some((t) => /regression test/.test(t))).toBe(true);
    expect(drafts.length).toBeLessThanOrEqual(5);
    expect(drafts[0]!.why).toMatch(/^Root cause mentions "/);
    expect(drafts.every((d) => d.dueInDays === 14)).toBe(true); // SEV1
    expect(drafts[0]!.suggestedOwnerName).toBe('Priya');
  });
  it('a new incident with no root cause still gets the two generic checks', () => {
    const d = draftActionItems({ ...demoIncident(), description: '', summary: 'Weird thing' }, seedIncidents(), seedActions());
    expect(d.map((x) => x.title)).toEqual(['Add a regression test that reproduces "Weird thing"', 'Alert on timeout and db-pool for payments-api before users notice']);
  });
});
