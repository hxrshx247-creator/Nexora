// Add-on 7: web trigger that turns PagerDuty, Opsgenie, incident.io or generic JSON into a Jira
// incident, then matches it and alerts, exactly like an incident filed by hand.
// URL: `forge webtrigger` prints it. Protect it with a secret: forge variables set --encrypt
// NEXORA_WEBHOOK_SECRET <value>, and call it with ?secret=<value> (or an X-Nexora-Secret header).
import { kvs } from '@forge/kvs';
import type { IncidentSource } from '../shared/types';
import * as store from './storage';
import * as svc from './services/core';
import * as jira from './clients/jira';
import { normalizeIncident, type ExternalIncident } from './services/sources';

interface WebTriggerRequest {
  method: string;
  body?: string;
  headers?: Record<string, string[]>;
  queryParameters?: Record<string, string[]>;
}

const reply = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': ['application/json'] },
  body: JSON.stringify(body),
});

const SOURCES: IncidentSource[] = ['pagerduty', 'opsgenie', 'incidentio', 'generic'];

export async function incidentWebhook(req: WebTriggerRequest) {
  const secret = process.env.NEXORA_WEBHOOK_SECRET;
  const given = req.queryParameters?.secret?.[0] ?? req.headers?.['x-nexora-secret']?.[0];
  if (!secret) return reply(503, { error: 'Set NEXORA_WEBHOOK_SECRET first: forge variables set --encrypt NEXORA_WEBHOOK_SECRET <value>' });
  if (given !== secret) return reply(401, { error: 'Missing or wrong secret' });
  if (req.method !== 'POST') return reply(405, { error: 'POST a JSON body' });

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(req.body ?? '{}');
  } catch {
    return reply(400, { error: 'Body is not JSON' });
  }
  const q = req.queryParameters?.source?.[0] as IncidentSource | undefined;
  const source = q && SOURCES.includes(q) ? q : undefined;
  const ext = normalizeIncident(body, source);
  if (!ext) return reply(202, { ignored: true, reason: 'Not an incident-created event' });

  try {
    const key = await createFromExternal(ext);
    return reply(201, key);
  } catch (e) {
    console.error(e);
    return reply(502, { error: e instanceof Error ? e.message : String(e) });
  }
}

/** Creates the Jira incident once per external id, then ingests, matches and alerts. */
export async function createFromExternal(ext: ExternalIncident): Promise<{ issueKey: string; created: boolean; matches: number }> {
  const config = await svc.requireConfig();
  const dedupeKey = `external:${ext.source}:${ext.externalId}`;
  const existing = await kvs.get<string>(dedupeKey);
  if (existing) return { issueKey: existing, created: false, matches: (await store.getMatches(existing)).length };

  const [typeId, components] = await Promise.all([
    jira.issueTypeId(config.incidentProjectKey, ['Incident', 'Bug', 'Task']),
    jira.projectComponents(config.incidentProjectKey),
  ]);
  const known = new Map(components.map((c) => [c.toLowerCase(), c]));
  const paragraphs = [ext.description, ext.url ? `Source: ${ext.url}` : '', `Created by Nexora from ${ext.source} (${ext.externalId}).`].filter(Boolean);
  const issueKey = await jira.createIssue({
    project: { key: config.incidentProjectKey },
    issuetype: { id: typeId },
    summary: ext.title.slice(0, 250),
    description: {
      type: 'doc',
      version: 1,
      content: paragraphs.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
    },
    components: ext.services.filter((s) => known.has(s)).map((s) => ({ name: known.get(s) })),
    labels: [...ext.symptoms, ext.severity.toLowerCase(), `source-${ext.source}`].map((l) => l.replace(/\s+/g, '-')),
  });
  await kvs.set(dedupeKey, issueKey);

  // The created-issue trigger ignores the app's own events, so do its work here.
  await svc.ingestIncident(issueKey);
  const matches = await svc.runMatch(issueKey);
  await svc.alertNewMatches(matches);
  return { issueKey, created: true, matches: matches.length };
}
