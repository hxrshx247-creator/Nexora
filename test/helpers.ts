import type { ActionItem, Incident, PullRequestRef } from '../src/shared/types';
import { DEMO_INCIDENT, SEED_ACTIONS, SEED_INCIDENTS, dueDateFrom } from '../src/shared/seed-data';
import { computeLadder } from '../src/backend/services/ladder';

export const NOW = '2026-12-21T10:00:00.000Z';

export function seedIncidents(withRootCause = true): Incident[] {
  return SEED_INCIDENTS.map((s, i) => ({
    key: s.key,
    summary: s.summary,
    description: s.description,
    services: s.services,
    symptoms: s.symptoms,
    severity: s.severity,
    occurredAt: `2026-0${i + 2}-10T09:00:00.000Z`,
    rootCause: withRootCause ? s.rootCause : undefined,
    actionItemKeys: s.actionKeys,
    url: `https://shopline.atlassian.net/browse/${s.key}`,
  }));
}

export function demoIncident(): Incident {
  return { ...DEMO_INCIDENT, occurredAt: NOW, actionItemKeys: [], url: `https://shopline.atlassian.net/browse/INC-7` };
}

export function seedActions(): ActionItem[] {
  return SEED_ACTIONS.map((s, i) => {
    const prs: PullRequestRef[] = s.pr
      ? [{
          provider: 'github',
          repo: 'shopline/platform',
          number: 100 + i,
          state: s.pr === 'merged' ? 'MERGED' : 'OPEN',
          mergedAt: s.pr === 'merged' ? '2026-03-04T12:00:00Z' : undefined,
          url: `https://github.com/shopline/platform/pull/${100 + i}`,
        }]
      : [];
    const base = {
      key: s.key,
      dueDate: s.dueInDays === undefined ? undefined : dueDateFrom(new Date(NOW), s.dueInDays),
      jiraStatus: s.done ? 'Done' : 'To Do',
      isDone: s.done,
      labels: ['postmortem-action', ...(s.verified ? ['verified'] : [])],
      prs,
      fixVersion: s.fixVersion ? { name: s.fixVersion === 'released' ? '2026.11' : '2027.01', released: s.fixVersion === 'released' } : undefined,
      url: `https://shopline.atlassian.net/browse/${s.key}`,
    };
    const { stage, evidence } = computeLadder(base, NOW);
    return { ...base, incidentKey: s.incidentKey, title: s.title, ownerName: 'Priya', ownerAccountId: 'acc-1', stage, evidence, lastCheckedAt: NOW };
  });
}
