// Event triggers and the daily scheduled job. All call the shared services in services/core.ts.
import * as store from './storage';
import * as svc from './services/core';
import { AppError } from './errors';
import { reportAndScrub } from './services/privacy';

interface JiraIssueEvent {
  issue: { key: string; fields?: { project?: { key: string }; labels?: string[] } };
}
interface ConfluencePageEvent {
  content?: { id: string; type?: string };
}

async function configOrSkip() {
  const c = await store.getConfig();
  if (!c) console.log('Nexora is not configured yet, skipping event.');
  return c;
}

const projectOf = (key: string) => key.split('-')[0];

/** New incident: ingest, match, and alert on matches that still have unresolved fixes. */
export async function onIssueCreated(event: JiraIssueEvent): Promise<void> {
  const config = await configOrSkip();
  if (!config) return;
  const key = event.issue.key;
  if (projectOf(key) === config.actionProjectKey) {
    await onActionChanged(key, event.issue.fields?.labels, config.actionLabel);
    return;
  }
  if (projectOf(key) !== config.incidentProjectKey) return;
  await svc.ingestIncident(key);
  const matches = await svc.runMatch(key);
  const urls = await svc.alertNewMatches(matches);
  console.log(`${key}: ${matches.length} match(es), ${urls.length} alert(s) posted`);
}

/** Incident: re-ingest. Action item with the action label: refresh its stage. */
export async function onIssueUpdated(event: JiraIssueEvent): Promise<void> {
  const config = await configOrSkip();
  if (!config) return;
  const key = event.issue.key;
  if (projectOf(key) === config.incidentProjectKey) {
    await svc.ingestIncident(key);
    return;
  }
  if (projectOf(key) === config.actionProjectKey) await onActionChanged(key, event.issue.fields?.labels, config.actionLabel);
}

async function onActionChanged(key: string, labels: string[] | undefined, actionLabel: string) {
  const known = await store.getAction(key);
  const labelled = (labels ?? []).map((l) => l.toLowerCase()).includes(actionLabel);
  if (known || labelled) await svc.refreshActionItem(key);
}

/** Postmortem page created or edited: parse, store, link and refresh its action items. */
export async function onPageChanged(event: ConfluencePageEvent): Promise<void> {
  const config = await configOrSkip();
  if (!config || !event.content?.id) return;
  if (event.content.type && event.content.type !== 'page') return;
  try {
    const pm = await svc.ingestPostmortem(event.content.id);
    console.log(pm ? `Postmortem ${pm.pageId} → ${pm.incidentKey}, ${pm.actionItemKeys.length} action(s)` : `Page ${event.content.id} is not a postmortem`);
  } catch (e) {
    if (e instanceof AppError && e.code === 'NOT_CONFIGURED') return;
    throw e;
  }
}

export async function dailyCheck(): Promise<void> {
  if (!(await configOrSkip())) return;
  const r = await svc.dailyCheck();
  console.log(`Daily check: ${r.refreshed} refreshed, ${r.nudged} nudged`);
}

/** Add-on 6: the weekly reliability digest page. */
/** Weekly: personal data report (always, so a digest failure never skips it), then the digest. */
export async function weeklyDigest(): Promise<void> {
  const p = await reportAndScrub();
  console.log(`Privacy: reported ${p.reported} account(s), ${p.closed} closed, ${p.scrubbed} record(s) scrubbed`);
  if (!(await configOrSkip())) return;
  const r = await svc.publishDigest();
  console.log(r ? `Digest ${r.created ? 'created' : 'updated'}: ${r.url}` : 'Digest is turned off');
}
