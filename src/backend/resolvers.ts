// Custom UI resolvers. Every one returns the Result<T> envelope from the contract.
import Resolver from '@forge/resolver';
import type { AppConfig, IncidentView, LadderStage, Result } from '../shared/types';
import { LADDER_STAGES } from '../shared/types';
import * as store from './storage';
import * as svc from './services/core';
import { AppError } from './errors';
import { sortByRisk } from './services/stats';

const resolver = new Resolver();

function invalid(field: string): never {
  throw new AppError('INVALID_INPUT', `Missing or invalid field: ${field}`);
}
const str = (p: Record<string, unknown>, f: string): string =>
  typeof p[f] === 'string' && (p[f] as string).trim() ? (p[f] as string).trim() : invalid(f);

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: { code: e.code, message: e.message } };
    console.error(e);
    return { ok: false, error: { code: 'UPSTREAM_ERROR', message: e instanceof Error ? e.message : String(e) } };
  }
}

function define<P>(name: string, needsConfig: boolean, fn: (payload: P & Record<string, unknown>) => Promise<unknown>) {
  resolver.define(name, ({ payload }) =>
    wrap(async () => {
      if (needsConfig) await svc.requireConfig();
      return fn((payload ?? {}) as P & Record<string, unknown>);
    }),
  );
}

export function validateConfig(p: Record<string, unknown>): AppConfig {
  const t = Number(p.matchThreshold);
  if (!Number.isFinite(t) || t < 0 || t > 1) invalid('matchThreshold');
  if (p.prProvider !== 'github' && p.prProvider !== 'bitbucket') invalid('prProvider');
  const repo = typeof p.prRepo === 'string' ? p.prRepo.trim() : '';
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) invalid('prRepo');
  return {
    incidentProjectKey: str(p, 'incidentProjectKey').toUpperCase(),
    actionProjectKey: str(p, 'actionProjectKey').toUpperCase(),
    postmortemSpaceKey: str(p, 'postmortemSpaceKey'),
    postmortemLabel: str(p, 'postmortemLabel').toLowerCase(),
    actionLabel: str(p, 'actionLabel').toLowerCase(),
    matchThreshold: t,
    prProvider: p.prProvider,
    prRepo: repo,
  };
}

define('getConfig', false, async () => (await store.getConfig()) ?? null);

define('saveConfig', false, async (p) => {
  const c = validateConfig(p);
  await store.setConfig(c);
  return c;
});

define<{ issueKey: string }>('getIncidentView', true, async (p): Promise<IncidentView> => {
  const issueKey = str(p, 'issueKey');
  const incident = await store.getIncident(issueKey);
  if (!incident) throw new AppError('NOT_FOUND', `${issueKey} has not been ingested yet. Press Re-check.`);
  const postmortem = incident.postmortemPageId ? await store.getPostmortem(incident.postmortemPageId) : undefined;
  const matches = await Promise.all(
    (await store.getMatches(issueKey)).map(async (m) => ({ ...m, pastActions: await svc.pastActionsOf(m.pastIncidentKey) })),
  );
  return { incident, postmortem, matches };
});

define('runMatch', true, async (p) => {
  const issueKey = str(p, 'issueKey');
  await svc.ingestIncident(issueKey);
  return svc.runMatch(issueKey);
});

define('refreshActionItem', true, async (p) => svc.refreshActionItem(str(p, 'actionKey')));

define('setMatchFeedback', true, async (p) => {
  const newKey = str(p, 'newIncidentKey');
  const pastKey = str(p, 'pastIncidentKey');
  if (p.feedback !== 'confirmed' && p.feedback !== 'dismissed') invalid('feedback');
  const all = await store.getMatches(newKey);
  const i = all.findIndex((m) => m.pastIncidentKey === pastKey);
  if (i < 0) throw new AppError('NOT_FOUND', `No match between ${newKey} and ${pastKey}`);
  all[i] = { ...all[i]!, feedback: p.feedback as 'confirmed' | 'dismissed' };
  await store.putMatches(newKey, all);
  return all[i];
});

define('notifyOwners', true, async (p) => {
  const newKey = str(p, 'newIncidentKey');
  const pastKey = str(p, 'pastIncidentKey');
  const m = (await store.getMatches(newKey)).find((x) => x.pastIncidentKey === pastKey);
  if (!m) throw new AppError('NOT_FOUND', `No match between ${newKey} and ${pastKey}`);
  const actions = await svc.pastActionsOf(pastKey);
  const commentUrl = await svc.postRecurrenceComment(m);
  const mentioned = [
    ...new Set(
      actions.filter((a) => m.unresolvedActionKeys.includes(a.key) && a.ownerAccountId).map((a) => a.ownerAccountId!),
    ),
  ];
  return { commentUrl, mentioned };
});

define('listActionItems', true, async (p) => {
  const stages = Array.isArray(p.stage) ? (p.stage as unknown[]) : undefined;
  if (stages && !stages.every((s) => LADDER_STAGES.includes(s as LadderStage))) invalid('stage');
  const service = typeof p.service === 'string' && p.service ? p.service.toLowerCase() : undefined;
  let items = await store.listActionsStored();
  if (stages?.length) items = items.filter((a) => stages.includes(a.stage));
  if (service) {
    const incidents = await store.listIncidentsStored();
    const keys = new Set(incidents.filter((i) => i.services.includes(service)).map((i) => i.key));
    items = items.filter((a) => keys.has(a.incidentKey));
  }
  return sortByRisk(items);
});

define('listIncidents', true, async (p) => {
  const service = typeof p.service === 'string' && p.service ? p.service.toLowerCase() : undefined;
  const limit = p.limit === undefined ? 50 : Number(p.limit);
  if (!Number.isInteger(limit) || limit < 1) invalid('limit');
  const incidents = (await store.listIncidentsStored())
    .filter((i) => !service || i.services.includes(service))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, limit);
  return Promise.all(
    incidents.map(async (i) => ({
      ...i,
      matchCount: (await store.getMatches(i.key)).filter((m) => m.feedback !== 'dismissed').length,
    })),
  );
});

define('getDashboardStats', true, () => svc.computeStats());

define('syncAll', true, () => svc.syncAll());

export const handler = resolver.getDefinitions();
