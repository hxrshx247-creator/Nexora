// The service functions every entry point shares (events, daily job, UI resolvers, Rovo).
// Each rule lives once, in the pure modules this file wires to Jira, Confluence, GitHub and storage.
import type { ActionItem, AppConfig, DashboardStats, Incident, Postmortem, RecurrenceMatch, Severity } from '../../shared/types';
import * as jira from '../clients/jira';
import * as confluence from '../clients/confluence';
import { checkPr } from '../clients/github';
import * as store from '../storage';
import { AppError } from '../errors';
import { adfToText, normalizeList } from '../lib/text';
import { findMatches } from './matcher';
import { computeLadder } from './ladder';
import { extractPrRefs, parsePostmortemStorage, toPostmortem } from './parse';
import { nudgeCommentAdf, recurrenceCommentAdf } from './comment';
import { computeStatsFrom } from './stats';

const nowIso = () => new Date().toISOString();

/** Runs fn over items, at most `limit` at a time, so a sync fits in Forge's 25 s resolver limit. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
const SYNC_CONCURRENCY = 6;
const SEVERITY_LABEL = /^sev([1-4])$/;

export async function requireConfig(): Promise<AppConfig> {
  const c = await store.getConfig();
  if (!c) throw new AppError('NOT_CONFIGURED', 'Nexora is not configured yet. Open the Nexora settings page or run the seed script.');
  return c;
}

export function severityOf(labels: string[], priority?: string): Severity {
  for (const l of labels) {
    const m = l.toLowerCase().match(SEVERITY_LABEL);
    if (m) return `SEV${m[1]}` as Severity;
  }
  const p = (priority ?? '').toLowerCase();
  if (p === 'highest') return 'SEV1';
  if (p === 'high') return 'SEV2';
  if (p === 'low' || p === 'lowest') return 'SEV4';
  return 'SEV3';
}

export async function ingestIncident(issueKey: string): Promise<Incident> {
  const issue = await jira.getIssue(issueKey);
  const old = await store.getIncident(issueKey);
  const labels = issue.fields.labels ?? [];
  const incident: Incident = {
    key: issue.key,
    summary: issue.fields.summary,
    description: adfToText(issue.fields.description).trim(),
    services: normalizeList((issue.fields.components ?? []).map((c) => c.name)),
    symptoms: normalizeList(labels).filter((l) => !SEVERITY_LABEL.test(l)),
    severity: severityOf(labels, issue.fields.priority?.name),
    occurredAt: new Date(issue.fields.created).toISOString(),
    rootCause: old?.rootCause,
    postmortemPageId: old?.postmortemPageId,
    actionItemKeys: old?.actionItemKeys ?? [],
    url: `${await jira.siteUrl()}/browse/${issue.key}`,
  };
  await store.putIncident(incident);
  return incident;
}

/** Parses a postmortem page, links it to its incident and refreshes its action items. Null = not a postmortem. */
export async function ingestPostmortem(pageId: string): Promise<Postmortem | null> {
  const config = await requireConfig();
  const page = await confluence.getPage(pageId);
  if (page.spaceKey !== config.postmortemSpaceKey || !page.labels.includes(config.postmortemLabel.toLowerCase())) return null;
  const parsed = parsePostmortemStorage(page.storage, config.actionProjectKey);
  if (!parsed) return null;

  const pm = toPostmortem(page, parsed, nowIso());
  await store.putPostmortem(pm);

  const incident = (await store.getIncident(pm.incidentKey)) ?? (await ingestIncident(pm.incidentKey));
  await store.putIncident({
    ...incident,
    rootCause: pm.rootCause || incident.rootCause,
    postmortemPageId: pm.pageId,
    actionItemKeys: pm.actionItemKeys,
  });
  await mapLimit(pm.actionItemKeys, SYNC_CONCURRENCY, (key) => refreshActionItem(key, pm.incidentKey));
  return pm;
}

export async function refreshActionItem(actionKey: string, incidentKey?: string): Promise<ActionItem> {
  const [issue, remoteUrls, old] = await Promise.all([
    jira.getIssue(actionKey),
    jira.getRemoteLinkUrls(actionKey),
    store.getAction(actionKey),
  ]);
  const description = adfToText(issue.fields.description);
  const prs = await Promise.all(extractPrRefs([...remoteUrls, description]).map(checkPr));
  const releasedFirst = [...(issue.fields.fixVersions ?? [])].sort((a, b) => Number(b.released) - Number(a.released));
  const fv = releasedFirst[0];
  const now = nowIso();
  const base = {
    key: issue.key,
    dueDate: issue.fields.duedate ?? undefined,
    jiraStatus: issue.fields.status.name,
    isDone: issue.fields.status.statusCategory.key === 'done',
    labels: normalizeList(issue.fields.labels),
    prs,
    fixVersion: fv ? { name: fv.name, released: fv.released } : undefined,
    url: `${await jira.siteUrl()}/browse/${issue.key}`,
  };
  const { stage, evidence } = computeLadder(base, now);
  const item: ActionItem = {
    ...base,
    incidentKey: incidentKey ?? old?.incidentKey ?? '',
    title: issue.fields.summary,
    ownerAccountId: issue.fields.assignee?.accountId,
    ownerName: issue.fields.assignee?.displayName,
    stage,
    evidence,
    lastCheckedAt: now,
    nudgedStage: old?.nudgedStage,
  };
  await store.putAction(item);
  return item;
}

export async function runMatch(issueKey: string): Promise<RecurrenceMatch[]> {
  const config = await requireConfig();
  const incident = (await store.getIncident(issueKey)) ?? (await ingestIncident(issueKey));
  const [all, actions, previous] = await Promise.all([
    store.listIncidentsStored(),
    store.listActionsStored(),
    store.getMatches(issueKey),
  ]);
  const stageByKey = new Map(actions.map((a) => [a.key, a.stage]));
  const matches = findMatches(incident, all, {
    threshold: config.matchThreshold,
    now: nowIso(),
    actionStage: (k) => stageByKey.get(k),
    previous,
  });
  await store.putMatches(issueKey, matches);
  return matches;
}

export async function pastActionsOf(pastIncidentKey: string): Promise<ActionItem[]> {
  const past = await store.getIncident(pastIncidentKey);
  const items = await Promise.all((past?.actionItemKeys ?? []).map(store.getAction));
  return items.filter((a): a is ActionItem => !!a);
}

/** Posts the recurrence comment on the new incident, sets alertedAt and returns the comment URL. */
export async function postRecurrenceComment(match: RecurrenceMatch): Promise<string> {
  const past = await store.getIncident(match.pastIncidentKey);
  const actions = await pastActionsOf(match.pastIncidentKey);
  const url = await jira.addComment(match.newIncidentKey, recurrenceCommentAdf(match, past, actions));
  const all = await store.getMatches(match.newIncidentKey);
  await store.putMatches(
    match.newIncidentKey,
    all.map((m) => (m.pastIncidentKey === match.pastIncidentKey ? { ...m, alertedAt: nowIso() } : m)),
  );
  return url;
}

/** Event path: alert once for each match that is live, unalerted and has unresolved fixes. */
export async function alertNewMatches(matches: RecurrenceMatch[]): Promise<string[]> {
  const urls: string[] = [];
  for (const m of matches) {
    if (m.alertedAt || m.feedback === 'dismissed' || m.unresolvedActionKeys.length === 0) continue;
    urls.push(await postRecurrenceComment(m));
  }
  return urls;
}

export async function computeStats(): Promise<DashboardStats> {
  const [incidents, actions, matches] = await Promise.all([
    store.listIncidentsStored(),
    store.listActionsStored(),
    store.listAllMatches(),
  ]);
  return computeStatsFrom(incidents, actions, matches);
}

export async function syncAll(): Promise<{ incidents: number; postmortems: number; actions: number }> {
  const config = await requireConfig();
  await jira.siteUrl(); // cache the site URL once before the parallel work
  const incidentKeys = await jira.searchKeys(`project = "${config.incidentProjectKey}" ORDER BY created ASC`);
  await mapLimit(incidentKeys, SYNC_CONCURRENCY, ingestIncident);
  await store.ensureIndexed(incidentKeys);

  const pageIds = await confluence.findLabelledPageIds(config.postmortemSpaceKey, config.postmortemLabel);
  const pms = (await mapLimit(pageIds, SYNC_CONCURRENCY, ingestPostmortem)).filter((p): p is Postmortem => !!p);
  const seen = new Set(pms.flatMap((pm) => pm.actionItemKeys));

  // Action-labelled issues that no postmortem links yet still get a stage.
  const labelled = await jira.searchKeys(`project = "${config.actionProjectKey}" AND labels = "${config.actionLabel}"`);
  const unlinked = labelled.filter((k) => !seen.has(k));
  await mapLimit(unlinked, SYNC_CONCURRENCY, (k) => refreshActionItem(k));
  unlinked.forEach((k) => seen.add(k));

  // Matching reads only storage, so it runs after everything is in, oldest incident first.
  for (const k of incidentKeys) await runMatch(k);
  return { incidents: incidentKeys.length, postmortems: pms.length, actions: seen.size };
}

/** Daily job: refresh every action not VERIFIED, and nudge newly OVERDUE or CLOSED_NO_EVIDENCE items once. */
export async function dailyCheck(): Promise<{ refreshed: number; nudged: number }> {
  await requireConfig();
  const actions = await store.listActionsStored();
  let refreshed = 0;
  let nudged = 0;
  for (const a of actions) {
    if (a.stage === 'VERIFIED') continue;
    const fresh = await refreshActionItem(a.key, a.incidentKey);
    refreshed++;
    const risky = fresh.stage === 'OVERDUE' || fresh.stage === 'CLOSED_NO_EVIDENCE';
    if (risky && fresh.nudgedStage !== fresh.stage) {
      await jira.addComment(fresh.key, nudgeCommentAdf(fresh));
      await store.putAction({ ...fresh, nudgedStage: fresh.stage });
      nudged++;
    }
  }
  return { refreshed, nudged };
}
