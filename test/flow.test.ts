// End-to-end flow against an in-memory KVS and a fake Jira, Confluence and GitHub.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_ACTIONS, SEED_INCIDENTS, DEMO_INCIDENT, RELEASED_VERSION, UNRELEASED_VERSION, dueDateFrom } from '../src/shared/seed-data';
import { DEFAULT_CONFIG } from '../src/shared/types';

const db = new Map<string, unknown>();
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => structuredClone(db.get(k)),
    set: async (k: string, v: unknown) => void db.set(k, structuredClone(v)),
    delete: async (k: string) => void db.delete(k),
    query: () => {
      let prefix = '';
      const q = {
        where: (_: string, c: { prefix: string }) => ((prefix = c.prefix), q),
        limit: () => q,
        cursor: () => q,
        getMany: async () => ({
          results: [...db].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value: structuredClone(value) })),
        }),
      };
      return q;
    },
  },
  WhereConditions: { beginsWith: (prefix: string) => ({ prefix }) },
}));

// ---- fake site ----
const SITE = 'https://shopline.atlassian.net';
type Issue = Record<string, any>;
const issues = new Map<string, Issue>();
const remoteLinks = new Map<string, string[]>();
const pages = new Map<string, { title: string; storage: string; labels: string[] }>();
const prs = new Map<number, { state: string; merged: boolean; merged_at: string | null }>();
const comments: { key: string; body: any }[] = [];
let clock = Date.parse('2026-03-01T00:00:00Z');

function makeIssue(key: string, f: Partial<Issue>) {
  issues.set(key, {
    id: String(issues.size + 1),
    key,
    fields: {
      summary: '', description: null, components: [], labels: [], duedate: null, fixVersions: [],
      status: { name: 'To Do', statusCategory: { key: 'new' } }, assignee: { accountId: 'acc-priya', displayName: 'Priya' },
      project: { key: key.split('-')[0] }, created: new Date((clock += 86400000)).toISOString(), ...f,
    },
  });
}
const adf = (t: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const notFound = () => ({ ok: false, status: 404, json: async () => ({}), text: async () => 'not found' });

function jiraHandler(path: string, init?: { method?: string; body?: string }) {
  let m: RegExpMatchArray | null;
  if (path === '/rest/api/3/serverInfo') return ok({ baseUrl: SITE });
  if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/remotelink$/))) return ok((remoteLinks.get(m[1]!) ?? []).map((url) => ({ object: { url } })));
  if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/comment$/))) {
    comments.push({ key: m[1]!, body: JSON.parse(init!.body!).body });
    return ok({ id: String(comments.length) });
  }
  if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)/))) return issues.has(m[1]!) ? ok(issues.get(m[1]!)) : notFound();
  if (path === '/rest/api/3/search/jql') {
    const jql = JSON.parse(init!.body!).jql as string;
    const project = jql.match(/project = "(\w+)"/)![1];
    const label = jql.match(/labels = "([\w-]+)"/)?.[1];
    const keys = [...issues.values()].filter((i) => i.fields.project.key === project && (!label || i.fields.labels.includes(label))).map((i) => ({ key: i.key }));
    return ok({ issues: keys });
  }
  throw new Error(`unhandled Jira ${path}`);
}
function confluenceHandler(path: string) {
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/wiki\/api\/v2\/pages\/(\d+)/))) {
    const p = pages.get(m[1]!)!;
    return ok({ id: m[1], title: p.title, spaceId: '9', body: { storage: { value: p.storage } }, labels: { results: p.labels.map((name) => ({ name })) }, _links: { webui: `/spaces/SRE/pages/${m[1]}`, base: `${SITE}/wiki` } });
  }
  if (path.startsWith('/wiki/api/v2/spaces/9')) return ok({ key: 'SRE' });
  if (path.startsWith('/wiki/rest/api/content/search')) return ok({ results: [...pages.keys()].map((id) => ({ id })), size: pages.size });
  throw new Error(`unhandled Confluence ${path}`);
}

vi.mock('@forge/api', () => {
  const route = (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), '');
  const asApp = () => ({
    requestJira: async (path: string, init?: any) => jiraHandler(path, init),
    requestConfluence: async (path: string) => confluenceHandler(path),
  });
  const fetch = async (url: string) => {
    const n = Number(url.match(/pulls\/(\d+)$/)![1]);
    return prs.has(n) ? ok(prs.get(n)) : notFound();
  };
  return { default: { asApp, fetch }, asApp, route, fetch };
});

const flowSeed = async () => {
  const { setConfig } = await import('../src/backend/storage');
  await setConfig({ ...DEFAULT_CONFIG, prRepo: 'shopline/platform' });
  let pr = 100;
  for (const a of SEED_ACTIONS) {
    const links: string[] = [];
    if (a.pr) {
      pr++;
      prs.set(pr, a.pr === 'merged' ? { state: 'closed', merged: true, merged_at: '2026-03-04T10:00:00Z' } : { state: 'open', merged: false, merged_at: null });
      links.push(`https://github.com/shopline/platform/pull/${pr}`);
    }
    remoteLinks.set(a.key, links);
    makeIssue(a.key, {
      summary: a.title,
      labels: ['postmortem-action', ...(a.verified ? ['verified'] : [])],
      duedate: a.dueInDays === undefined ? null : dueDateFrom(new Date('2026-12-21T10:00:00Z'), a.dueInDays),
      status: a.done ? { name: 'Done', statusCategory: { key: 'done' } } : { name: 'To Do', statusCategory: { key: 'new' } },
      fixVersions: a.fixVersion ? [{ name: a.fixVersion === 'released' ? RELEASED_VERSION : UNRELEASED_VERSION, released: a.fixVersion === 'released' }] : [],
    });
  }
  for (const [i, s] of SEED_INCIDENTS.entries()) {
    makeIssue(s.key, { summary: s.summary, description: adf(s.description), components: s.services.map((name) => ({ name })), labels: [...s.symptoms, s.severity.toLowerCase()] });
    pages.set(String(1000 + i), {
      title: s.postmortemTitle,
      labels: ['postmortem'],
      storage: `<table><tbody><tr><th>Incident</th><td>${s.key}</td></tr><tr><th>Services</th><td>${s.services.join(', ')}</td></tr><tr><th>Root cause</th><td>${s.rootCause}</td></tr></tbody></table><ul>${s.actionKeys.map((k) => `<li><a href="${SITE}/browse/${k}">${k}</a></li>`).join('')}</ul>`,
    });
  }
};

beforeEach(() => {
  db.clear(); issues.clear(); remoteLinks.clear(); pages.clear(); prs.clear(); comments.length = 0;
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'));
});

describe('full flow', () => {
  it('sync, then a new incident is matched and alerted once', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const triggers = await import('../src/backend/triggers');
    const { handler } = await import('../src/backend/resolvers');
    const call = (functionKey: string, payload: unknown) => (handler as any)({ call: { functionKey, payload }, context: {} });

    expect(await core.syncAll()).toEqual({ incidents: 6, postmortems: 6, actions: 11 });
    const stages = Object.fromEntries((await import('../src/backend/storage').then((s) => s.listActionsStored())).map((a) => [a.key, a.stage]));
    expect(stages).toEqual(Object.fromEntries(SEED_ACTIONS.map((a) => [a.key, a.expectedStage])));
    expect(comments).toHaveLength(0); // seeding raised no alerts

    makeIssue('INC-7', { summary: DEMO_INCIDENT.summary, description: adf(DEMO_INCIDENT.description), components: [{ name: 'payments-api' }], labels: ['timeout', 'db-pool', 'sev1'] });
    await triggers.onIssueCreated({ issue: { key: 'INC-7' } });
    expect(comments).toHaveLength(1);
    expect(comments[0]!.key).toBe('INC-7');
    const text = JSON.stringify(comments[0]!.body);
    expect(text).toContain('Possible recurrence of ');
    expect(text).toContain('ENG-41');
    expect(text).toContain('Done in Jira, but no merged PR');
    expect(text).toContain('Overdue since 2 Dec');

    // Re-running does not alert again.
    await triggers.onIssueCreated({ issue: { key: 'INC-7' } });
    expect(comments).toHaveLength(1);

    const view = await call('getIncidentView', { issueKey: 'INC-7' });
    expect(view.ok).toBe(true);
    expect(view.data.incident.severity).toBe('SEV1');
    expect(view.data.matches.map((m: any) => [m.pastIncidentKey, m.score, m.pastActions.length])).toEqual([['INC-3', 0.9, 2]]);

    const stats = await call('getDashboardStats', {});
    expect(stats.data.recurrenceCount).toBe(1);
    expect(stats.data.incidentCount).toBe(7); // parallel sync kept every incident in the index

    const list = await call('listActionItems', { service: 'payments-api' });
    expect(list.data.map((a: any) => a.key)).toEqual(['ENG-41', 'ENG-42', 'ENG-44']);

    const dismissed = await call('setMatchFeedback', { newIncidentKey: 'INC-7', pastIncidentKey: 'INC-3', feedback: 'dismissed' });
    expect(dismissed.data.feedback).toBe('dismissed');
    expect((await call('getDashboardStats', {})).data.recurrenceCount).toBe(0);
  });

  it('daily check nudges risky items once', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    await core.syncAll();
    expect(await core.dailyCheck()).toEqual({ refreshed: 8, nudged: 4 });
    expect(comments.map((c) => c.key).sort()).toEqual(['ENG-41', 'ENG-42', 'ENG-47', 'ENG-52']);
    expect((await core.dailyCheck()).nudged).toBe(0);
  });

  it('resolvers validate input and require config', async () => {
    const { handler } = await import('../src/backend/resolvers');
    const call = (functionKey: string, payload: unknown) => (handler as any)({ call: { functionKey, payload }, context: {} });
    expect(await call('getConfig', {})).toEqual({ ok: true, data: null });
    expect((await call('getDashboardStats', {})).error.code).toBe('NOT_CONFIGURED');
    expect((await call('saveConfig', { ...DEFAULT_CONFIG, matchThreshold: 2 })).error).toEqual({ code: 'INVALID_INPUT', message: 'Missing or invalid field: matchThreshold' });
    expect((await call('saveConfig', DEFAULT_CONFIG)).ok).toBe(true);
    expect((await call('runMatch', {})).error.code).toBe('INVALID_INPUT');
  });

  it('Rovo actions answer from stored data', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const rovo = await import('../src/backend/rovo');
    await core.syncAll();
    const status: any = await rovo.getFixStatus({ issueKey: 'inc-3' });
    expect(status.fixes.map((f: any) => [f.key, f.stage])).toEqual([['ENG-41', 'CLOSED_NO_EVIDENCE'], ['ENG-42', 'OVERDUE']]);
    const unverified: any = await rovo.listUnverifiedFixes({ service: 'payments-api' });
    expect(unverified.count).toBe(2);
    expect(await rovo.getFixStatus({})).toEqual({ error: 'Give me an incident key, such as INC-3.' });
  });
});

describe('config fallback', () => {
  it('uses the NEXORA_CONFIG variable until a config is saved', async () => {
    const { getConfig } = await import('../src/backend/storage');
    expect(await getConfig()).toBeUndefined();
    process.env.NEXORA_CONFIG = '{"prRepo":"shopline/platform","matchThreshold":0.6}';
    expect(await getConfig()).toMatchObject({ incidentProjectKey: 'INC', prRepo: 'shopline/platform', matchThreshold: 0.6 });
    delete process.env.NEXORA_CONFIG;
  });
});

describe('config fallback word', () => {
  it('accepts NEXORA_CONFIG=default', async () => {
    const { getConfig } = await import('../src/backend/storage');
    process.env.NEXORA_CONFIG = 'default';
    expect(await getConfig()).toEqual(DEFAULT_CONFIG);
    delete process.env.NEXORA_CONFIG;
  });
});
