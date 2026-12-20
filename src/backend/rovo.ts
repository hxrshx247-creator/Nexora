// Rovo actions for the "Recurrence Investigator" agent. They answer only from stored
// data, with issue keys and links, so the agent can cite them.
import type { ActionItem } from '../shared/types';
import * as store from './storage';
import * as svc from './services/core';
import { AppError } from './errors';
import { isIneffective, stagePhrase } from './services/ladder';
import { sortByRisk } from './services/stats';

interface RovoRequest {
  issueKey?: string;
  service?: string;
  context?: { jira?: { issueKey?: string } };
}

const keyFrom = (p: RovoRequest) => (p.issueKey ?? p.context?.jira?.issueKey ?? '').trim().toUpperCase();

function action(a: ActionItem) {
  return {
    key: a.key,
    title: a.title,
    owner: a.ownerName ?? 'unassigned',
    stage: a.stage,
    status: stagePhrase(a),
    verified: a.stage === 'VERIFIED',
    fixDidNotHold: isIneffective(a), // verified, yet the failure came back
    evidence: a.evidence.map((e) => e.detail),
    url: a.url,
  };
}

async function guard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    return { error: e instanceof AppError ? e.message : `Lookup failed: ${String(e)}` };
  }
}

export const findSimilarIncidents = (payload: RovoRequest) =>
  guard(async () => {
    const key = keyFrom(payload);
    if (!key) throw new AppError('INVALID_INPUT', 'Give me an incident key, such as INC-7.');
    await svc.ingestIncident(key);
    const matches = await svc.runMatch(key);
    const live = matches.filter((m) => m.feedback !== 'dismissed');
    return {
      incident: key,
      matchCount: live.length,
      note: live.length ? undefined : 'No past incident scored above the match threshold.',
      matches: await Promise.all(
        live.map(async (m) => ({
          pastIncident: m.pastIncidentKey,
          summary: m.pastSummary,
          url: (await store.getIncident(m.pastIncidentKey))?.url,
          score: m.score,
          reasons: m.reasons.map((r) => r.detail),
          unverifiedFixes: m.unresolvedActionKeys,
        })),
      ),
    };
  });

export const getFixStatus = (payload: RovoRequest) =>
  guard(async () => {
    const key = keyFrom(payload);
    if (!key) throw new AppError('INVALID_INPUT', 'Give me an incident key, such as INC-3.');
    const incident = await store.getIncident(key);
    if (!incident) throw new AppError('NOT_FOUND', `I have no record of ${key}.`);
    const actions = await Promise.all(incident.actionItemKeys.map((k) => svc.refreshActionItem(k, key)));
    return {
      incident: key,
      summary: incident.summary,
      rootCause: incident.rootCause ?? 'No postmortem found',
      fixes: sortByRisk(actions).map(action),
    };
  });

export const listUnverifiedFixes = (payload: RovoRequest) =>
  guard(async () => {
    await svc.requireConfig();
    const service = payload.service?.trim().toLowerCase();
    const incidents = await store.listIncidentsStored();
    const keys = service ? new Set(incidents.filter((i) => i.services.includes(service)).map((i) => i.key)) : null;
    const risky = (await store.listActionsStored()).filter(
      (a) => ['CLOSED_NO_EVIDENCE', 'OVERDUE', 'OPEN'].includes(a.stage) && (!keys || keys.has(a.incidentKey)),
    );
    const ineffective = (await store.listActionsStored()).filter(
      (a) => isIneffective(a) && (!keys || keys.has(a.incidentKey)),
    );
    return {
      service: service ?? 'all services',
      count: risky.length,
      fixes: sortByRisk(risky).map(action),
      verifiedButCameBack: ineffective.map(action),
    };
  });

export const getReliabilityTrends = (payload: RovoRequest & { months?: number | string }) =>
  guard(async () => {
    const months = Math.min(24, Math.max(1, Number(payload.months) || 6));
    const t = await svc.getTrends(months);
    const service = payload.service?.trim().toLowerCase();
    return { ...t, services: service ? t.services.filter((s) => s.service === service) : t.services };
  });

export const draftActionItems = (payload: RovoRequest) =>
  guard(async () => {
    const key = keyFrom(payload);
    if (!key) throw new AppError('INVALID_INPUT', 'Give me an incident key, such as INC-7.');
    const drafts = await svc.draftActionItems(key);
    return {
      incident: key,
      note: 'These are suggestions only. Nothing was created. An engineer approves them in the Nexora panel.',
      drafts,
    };
  });
