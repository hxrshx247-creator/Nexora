// Custom UI resolvers. Every one returns the Result<T> envelope from the contract.
import Resolver from '@forge/resolver';
import type { AppConfig, DraftActionItem, IncidentView, LadderStage, Result } from '../shared/types';
import { DEFAULT_CONFIG, LADDER_STAGES } from '../shared/types';
import * as store from './storage';
import * as svc from './services/core';
import { AppError } from './errors';
import { sortByRisk } from './services/stats';
import { loadDemoStep } from './services/demo';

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

function define<P>(
  name: string,
  needsConfig: boolean,
  fn: (payload: P & Record<string, unknown>, accountId?: string) => Promise<unknown>,
) {
  resolver.define(name, ({ payload, context }) =>
    wrap(async () => {
      if (needsConfig) await svc.requireConfig();
      return fn((payload ?? {}) as P & Record<string, unknown>, (context as { accountId?: string } | undefined)?.accountId);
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
    ...validateAddOns(p),
  };
}

const ACCOUNT_ID = /^[\w:-]{6,128}$/;
const idList = (v: unknown, field: string): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' && ACCOUNT_ID.test(x))) invalid(field);
  return v as string[];
};

/** The optional add-on settings. Absent fields fall back to DEFAULT_CONFIG. */
function validateAddOns(p: Record<string, unknown>): Partial<AppConfig> {
  const out: Partial<AppConfig> = {
    semanticMatching: p.semanticMatching === undefined ? DEFAULT_CONFIG.semanticMatching : p.semanticMatching === true,
    digestEnabled: p.digestEnabled === undefined ? DEFAULT_CONFIG.digestEnabled : p.digestEnabled === true,
    escalationAccountIds: idList(p.escalationAccountIds, 'escalationAccountIds'),
    escalationByService: {},
  };
  const env = p.deploymentEnvironment === undefined ? DEFAULT_CONFIG.deploymentEnvironment : p.deploymentEnvironment;
  if (typeof env !== 'string' || !/^[\w .-]{0,64}$/.test(env)) invalid('deploymentEnvironment');
  out.deploymentEnvironment = env.trim();
  const days = p.escalationDays === undefined ? DEFAULT_CONFIG.escalationDays : Number(p.escalationDays);
  if (!Number.isInteger(days) || days! < 1 || days! > 90) invalid('escalationDays');
  out.escalationDays = days;
  if (p.escalationByService !== undefined) {
    if (typeof p.escalationByService !== 'object' || p.escalationByService === null || Array.isArray(p.escalationByService)) {
      invalid('escalationByService');
    }
    for (const [service, ids] of Object.entries(p.escalationByService as Record<string, unknown>)) {
      out.escalationByService![service.trim().toLowerCase()] = idList(ids, `escalationByService.${service}`);
    }
  }
  return out;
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
    (await store.getMatches(issueKey)).map(async (m) => ({
      ...m,
      pastActions: await svc.pastActionsOf(m.pastIncidentKey),
      pastOccurredAt: (await store.getIncident(m.pastIncidentKey))?.occurredAt,
    })),
  );
  return { incident, postmortem, matches };
});

/** Only issues in the incident project are incidents; anything else would be ingested by mistake. */
async function incidentKey(p: Record<string, unknown>): Promise<string> {
  const issueKey = str(p, 'issueKey').toUpperCase();
  const { incidentProjectKey } = await svc.requireConfig();
  if (!issueKey.startsWith(`${incidentProjectKey}-`)) {
    throw new AppError('INVALID_INPUT', `${issueKey} is not in the incident project ${incidentProjectKey}. Nexora checks incidents only.`);
  }
  return issueKey;
}

define('runMatch', true, async (p) => {
  const issueKey = await incidentKey(p);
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
  await svc.syncRecurrences(newKey, all);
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
  if (p.ineffective === true) items = items.filter((a) => a.stage === 'VERIFIED' && !!a.recurredIn?.length);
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
    incidents.map(async (i) => {
      const live = (await store.getMatches(i.key)).filter((m) => m.feedback !== 'dismissed');
      return { ...i, matchCount: live.length, matchedKeys: live.map((m) => m.pastIncidentKey) };
    }),
  );
});

define('getDashboardStats', true, () => svc.computeStats());

// ---- Add-on resolvers ----

define('getTrends', true, async (p) => {
  const months = p.months === undefined ? 6 : Number(p.months);
  if (!Number.isInteger(months) || months < 1 || months > 24) invalid('months');
  return svc.getTrends(months);
});

define('draftActionItems', true, async (p) => svc.draftActionItems(await incidentKey(p)));

define('createActionItems', true, async (p) => {
  const issueKey = await incidentKey(p);
  const drafts = Array.isArray(p.drafts) ? (p.drafts as DraftActionItem[]) : invalid('drafts');
  if (!drafts.length || drafts.length > 10) invalid('drafts');
  for (const d of drafts) {
    if (typeof d?.title !== 'string' || !d.title.trim()) invalid('drafts.title');
    if (!Number.isInteger(d.dueInDays) || d.dueInDays < 1 || d.dueInDays > 365) invalid('drafts.dueInDays');
  }
  return svc.createActionItems(issueKey, drafts);
});

define('publishDigest', true, async () => svc.publishDigest(true));

define('syncAll', true, () => svc.syncAll());

/** One resumable step of "Load demo data". The UI calls it until done, then runs syncAll. */
define('loadDemoData', true, async (_p, accountId) => loadDemoStep(await svc.requireConfig(), accountId));

export const handler = resolver.getDefinitions();
