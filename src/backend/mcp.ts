// Add-on 10: Nexora as an MCP server (Forge `rovo:mcp`), so Claude, Cursor or any MCP client
// can ask "has this happened before, and did we fix it?" from outside Jira.
//
// Two platform rules shape this file:
// - Forge blocks api.asApp() for MCP-invoked actions, so these tools never call Jira, Confluence
//   or GitHub as the app. They answer from Nexora's stored records (kept fresh by the triggers
//   and the daily job) and use api.asUser() only to check what the caller may see.
// - The caller sees only incidents and fixes in issues they can open in Jira, so an MCP client
//   never reveals more than Jira itself would.
// Tools return plain text (Markdown), the format every MCP client shows as-is.
import api, { route } from '@forge/api';
import type { ActionItem, Incident, RecurrenceMatch, Trends } from '../shared/types';
import * as store from './storage';
import * as svc from './services/core';
import { AppError } from './errors';
import { isIneffective, stagePhrase } from './services/ladder';
import { sortByRisk } from './services/stats';
import { formatDay } from './lib/text';

interface McpRequest {
  issueKey?: string;
  service?: string;
  months?: number | string;
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

function keyOf(p: McpRequest, example: string): string {
  const key = (p.issueKey ?? '').trim().toUpperCase();
  if (!ISSUE_KEY.test(key)) throw new AppError('INVALID_INPUT', `Give me an incident key, such as ${example}.`);
  return key;
}

// ---- Permission checks, as the caller ----

async function userCanSeeIssue(key: string): Promise<boolean> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=project`);
  return res.ok;
}

async function userCanBrowseProject(projectKey: string): Promise<boolean> {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`);
  return res.ok;
}

/** Keeps only the keys the caller can open, checking a few at a time. */
async function visibleKeys(keys: string[]): Promise<Set<string>> {
  const unique = [...new Set(keys)];
  const seen = await svc.mapLimit(unique, 6, async (k) => ((await userCanSeeIssue(k)) ? k : null));
  return new Set(seen.filter((k): k is string => !!k));
}

async function requireIssue(key: string): Promise<void> {
  // Same message for "missing" and "no access", so the tool never confirms an issue exists.
  if (!(await userCanSeeIssue(key))) throw new AppError('NOT_FOUND', `I can't find ${key}, or you don't have access to it in Jira.`);
}

async function requireProjects(...projectKeys: string[]): Promise<void> {
  for (const p of new Set(projectKeys)) {
    if (!(await userCanBrowseProject(p))) throw new AppError('NOT_FOUND', `You don't have access to the ${p} project in Jira.`);
  }
}

// ---- Text formatting (pure, tested) ----

const link = (key: string, url?: string) => (url ? `[${key}](${url})` : key);
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function fixLine(a: ActionItem): string {
  const flag = isIneffective(a) ? ' ⚠ verified, yet the failure came back' : '';
  const proof = a.evidence.map((e) => e.detail).join('; ');
  return `- ${link(a.key, a.url)} ${a.title}: **${stagePhrase(a)}**${flag} (owner ${a.ownerName ?? 'unassigned'}). ${proof}`.trim();
}

export function similarText(key: string, matches: RecurrenceMatch[], incidents: Map<string, Incident>, hidden: number): string {
  if (!matches.length) {
    const tail = hidden ? ` ${hidden} more match${hidden === 1 ? ' is' : 'es are'} in issues you can't open.` : '';
    return `No past incident looks like ${key} above the match threshold.${tail}`;
  }
  const lines = [`${key} looks like ${matches.length} past incident${matches.length === 1 ? '' : 's'}:`, ''];
  for (const m of matches) {
    const past = incidents.get(m.pastIncidentKey);
    lines.push(`### ${link(m.pastIncidentKey, past?.url)} ${m.pastSummary} (score ${m.score.toFixed(2)})`);
    lines.push(...m.reasons.map((r) => `- ${r.detail}`));
    if (m.unresolvedActionKeys.length) lines.push(`- Fixes from then that are not verified: ${m.unresolvedActionKeys.join(', ')}`);
    if (m.ineffectiveFixKeys?.length) lines.push(`- Fixes that were verified, yet this came back: ${m.ineffectiveFixKeys.join(', ')}`);
    if (m.feedback === 'confirmed') lines.push('- An engineer confirmed this match.');
    lines.push('');
  }
  if (hidden) lines.push(`${hidden} more match${hidden === 1 ? ' is' : 'es are'} in issues you can't open.`);
  lines.push('Use get-fix-status on a past incident to see the evidence for each fix.');
  return lines.join('\n').trim();
}

export function fixStatusText(incident: Incident, fixes: ActionItem[], hidden: number): string {
  const lines = [
    `## ${link(incident.key, incident.url)} ${incident.summary}`,
    `Root cause: ${incident.rootCause ?? 'no postmortem found yet'}`,
    '',
  ];
  if (!fixes.length) lines.push(hidden ? 'You cannot open any of its fixes in Jira.' : 'This incident has no tracked fixes.');
  else {
    const verified = fixes.filter((a) => a.stage === 'VERIFIED' && !isIneffective(a)).length;
    lines.push(`${verified} of ${fixes.length} fixes are verified. Riskiest first:`);
    lines.push(...sortByRisk(fixes).map(fixLine));
    const checked = fixes.map((a) => a.lastCheckedAt).sort()[0];
    if (checked) lines.push('', `Evidence last checked ${formatDay(checked)}.`);
  }
  if (hidden && fixes.length) lines.push(`${hidden} more fix${hidden === 1 ? ' is' : 'es are'} in issues you can't open.`);
  return lines.join('\n').trim();
}

export function unverifiedText(service: string | undefined, risky: ActionItem[], ineffective: ActionItem[]): string {
  const scope = service ? `for ${service}` : 'across all services';
  const lines: string[] = [];
  lines.push(risky.length ? `${risky.length} fix${risky.length === 1 ? ' has' : 'es have'} no evidence of shipping ${scope}, riskiest first:` : `Every tracked fix ${scope} has evidence it shipped.`);
  lines.push(...sortByRisk(risky).map(fixLine));
  if (ineffective.length) {
    lines.push('', 'These were verified, yet the failure came back, so the fix itself is in question:');
    lines.push(...ineffective.map(fixLine));
  }
  return lines.join('\n').trim();
}

export function trendsText(t: Trends, service?: string): string {
  const services = service ? t.services.filter((s) => s.service === service) : t.services;
  const lines = [`Recurrence rate: ${pct(t.recurrenceRate)} of incidents matched an earlier one.`, '', '| Month | Incidents | Recurrences |', '|---|---|---|'];
  lines.push(...t.months.map((m) => `| ${m.month} | ${m.incidents} | ${m.recurrences} |`));
  lines.push('', '| Service | Incidents | Recurrences | Fixes done | On time | Verified | At risk | Did not hold |', '|---|---|---|---|---|---|---|---|');
  lines.push(
    ...services.map(
      (s) =>
        `| ${s.service} | ${s.incidents} | ${s.recurrences} | ${pct(s.completionRate)} | ${s.onTimeRate === null ? 'n/a' : pct(s.onTimeRate)} | ${pct(s.verificationRate)} | ${s.atRisk} | ${s.ineffectiveFixes} |`,
    ),
  );
  if (service && !services.length) lines.push('', `No incidents are recorded for ${service}.`);
  return lines.join('\n');
}

// ---- Tools ----

async function guard(fn: () => Promise<string>): Promise<string> {
  try {
    return await fn();
  } catch (e) {
    return e instanceof AppError ? e.message : `Nexora could not answer: ${String(e)}`;
  }
}

async function storedIncident(key: string): Promise<Incident> {
  const incident = await store.getIncident(key);
  if (!incident) throw new AppError('NOT_FOUND', `Nexora has not tracked ${key} yet. It picks up incidents when they are created in Jira; open ${key} in Jira and press Check now in the Nexora panel.`);
  return incident;
}

export const mcpFindSimilar = (payload: McpRequest) =>
  guard(async () => {
    const key = keyOf(payload, 'INC-7');
    await requireIssue(key);
    await storedIncident(key);
    // runMatch only reads and writes Nexora storage when the incident is stored, so no app calls.
    const live = (await svc.runMatch(key)).filter((m) => m.feedback !== 'dismissed');
    const visible = await visibleKeys(live.map((m) => m.pastIncidentKey));
    const shown = live.filter((m) => visible.has(m.pastIncidentKey));
    const incidents = new Map((await store.listIncidentsStored()).map((i) => [i.key, i]));
    return similarText(key, shown, incidents, live.length - shown.length);
  });

export const mcpFixStatus = (payload: McpRequest) =>
  guard(async () => {
    const key = keyOf(payload, 'INC-3');
    await requireIssue(key);
    const incident = await storedIncident(key);
    const stored = (await Promise.all(incident.actionItemKeys.map(store.getAction))).filter((a): a is ActionItem => !!a);
    const visible = await visibleKeys(stored.map((a) => a.key));
    const fixes = stored.filter((a) => visible.has(a.key));
    return fixStatusText(incident, fixes, stored.length - fixes.length);
  });

export const mcpUnverifiedFixes = (payload: McpRequest) =>
  guard(async () => {
    const config = await svc.requireConfig();
    await requireProjects(config.incidentProjectKey, config.actionProjectKey);
    const service = payload.service?.trim().toLowerCase() || undefined;
    const incidents = await store.listIncidentsStored();
    const scope = service ? new Set(incidents.filter((i) => i.services.includes(service)).map((i) => i.key)) : null;
    const actions = (await store.listActionsStored()).filter((a) => !scope || scope.has(a.incidentKey));
    const candidates = actions.filter((a) => ['CLOSED_NO_EVIDENCE', 'OVERDUE', 'OPEN'].includes(a.stage) || isIneffective(a));
    const visible = await visibleKeys(candidates.map((a) => a.key));
    const mine = candidates.filter((a) => visible.has(a.key));
    return unverifiedText(service, mine.filter((a) => !isIneffective(a)), mine.filter(isIneffective));
  });

export const mcpTrends = (payload: McpRequest) =>
  guard(async () => {
    const config = await svc.requireConfig();
    await requireProjects(config.incidentProjectKey, config.actionProjectKey);
    const months = Math.min(24, Math.max(1, Number(payload.months) || 6));
    return trendsText(await svc.getTrends(months), payload.service?.trim().toLowerCase() || undefined);
  });

export const mcpDraftActions = (payload: McpRequest) =>
  guard(async () => {
    const key = keyOf(payload, 'INC-7');
    await requireIssue(key);
    await storedIncident(key);
    const drafts = await svc.draftActionItems(key);
    if (!drafts.length) return `I have no suggestions for ${key}: its root cause is not recorded yet.`;
    return [
      `Suggested action items for ${key}. Nothing was created; an engineer approves them in the Nexora panel in Jira.`,
      '',
      ...drafts.map((d) => `- ${d.title} (owner ${d.suggestedOwnerName ?? 'to pick'}, due in ${d.dueInDays} days). Why: ${d.why}`),
    ].join('\n');
  });
