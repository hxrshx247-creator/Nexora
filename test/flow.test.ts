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
const issueLinks: [string, string][] = [];
const digestPages = new Map<string, { id: string; title: string; storage: string; version: number }>();
const deployments: { id: number; sha: string; state: string; created_at: string }[] = [];
const ancestry = new Map<string, string[]>(); // deployed sha -> shas it contains
const userDenied = new Set<string>(); // issue or project keys the calling user cannot open
const appBlocked = { on: false }; // Forge blocks asApp for MCP-invoked actions
const searchIndex = { lagging: false }; // a new site whose Confluence search has not indexed the pages yet
const closedAccounts = new Set<string>(); // accounts the privacy API reports as closed
const reportedAccounts: { accountId: string; updatedAt: string }[][] = [];
let clock = Date.parse('2026-03-01T00:00:00Z');
const versions: { id: string; name: string; released: boolean }[] = [];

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
  const post = init?.method === 'POST';
  if ((m = path.match(/^\/rest\/api\/3\/project\/([A-Z]+)$/))) return ok({ id: m[1] === 'ENG' ? '200' : '100', key: m[1] });
  if (path === '/rest/api/3/project/ENG/versions') return ok(versions);
  if (path === '/rest/api/3/version' && post) {
    const b = JSON.parse(init!.body!);
    const v = { id: String(900 + versions.length), name: b.name, released: b.released };
    versions.push(v);
    return ok(v);
  }
  if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/transitions$/))) {
    if (!post) return ok({ transitions: [{ id: '31', to: { statusCategory: { key: 'done' } } }] });
    issues.get(m[1]!)!.fields.status = { name: 'Done', statusCategory: { key: 'done' } };
    return ok(undefined);
  }
  if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/remotelink$/)) && post) {
    remoteLinks.set(m[1]!, [...(remoteLinks.get(m[1]!) ?? []), JSON.parse(init!.body!).object.url]);
    return ok({});
  }
  if (path === '/rest/api/3/serverInfo') return ok({ baseUrl: SITE });
  if ((m = path.match(/^\/rest\/api\/3\/project\/(\w+)\/components$/))) return ok(['payments-api', 'auth-service', 'notifications-worker'].map((name) => ({ name })));
  if (path.match(/^\/rest\/api\/3\/issue\/createmeta\/\w+\/issuetypes$/)) return ok({ issueTypes: [{ id: '1', name: 'Task' }, { id: '2', name: 'Incident' }] });
  if (path === '/rest/api/3/issueLink') {
    const b = JSON.parse(init!.body!);
    issueLinks.push([b.inwardIssue.key, b.outwardIssue.key]);
    return ok({});
  }
  if (path === '/rest/api/3/issue' && init?.method === 'POST') {
    const f = JSON.parse(init.body!).fields;
    const project = f.project.key as string;
    const n = Math.max(0, ...[...issues.keys()].filter((k) => k.startsWith(project + '-')).map((k) => Number(k.split('-')[1]))) + 1;
    const key = `${project}-${n}`;
    makeIssue(key, {
      summary: f.summary, description: f.description, components: f.components ?? [], labels: f.labels ?? [], duedate: f.duedate ?? null,
      fixVersions: (f.fixVersions ?? []).map((fv: { id: string }) => versions.find((v) => v.id === fv.id)),
      assignee: f.assignee ? { accountId: f.assignee.accountId, displayName: 'Assigned' } : null,
    });
    return ok({ key });
  }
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
function confluenceHandler(path: string, init?: { method?: string; body?: string }) {
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/wiki\/rest\/api\/content\/(\d+)\/label$/)) && init?.method === 'POST') {
    const d = digestPages.get(m[1]!)!;
    pages.set(m[1]!, { title: d.title, storage: d.storage, labels: JSON.parse(init.body!).map((l: { name: string }) => l.name) });
    digestPages.delete(m[1]!);
    return ok([]);
  }
  if (path === '/wiki/api/v2/spaces/9/pages?limit=250&status=current') return ok({ results: [...pages.keys(), ...digestPages.keys()].map((id) => ({ id })), _links: {} });
  if (path === '/wiki/api/v2/spaces?keys=SRE') return ok({ results: [{ id: '9' }] });
  if ((m = path.match(/^\/wiki\/api\/v2\/spaces\/9\/pages\?title=(.+)&limit=1$/))) {
    const hit = [...digestPages.values()].find((p) => p.title === m![1]);
    return ok({ results: hit ? [{ id: hit.id, version: { number: hit.version } }] : [] });
  }
  if (path === '/wiki/api/v2/pages' && init?.method === 'POST') {
    const b = JSON.parse(init.body!);
    const id = String(5000 + digestPages.size + pages.size);
    digestPages.set(id, { id, title: b.title, storage: b.body.value, version: 1 });
    return ok({ id, _links: { webui: `/spaces/SRE/pages/${id}`, base: `${SITE}/wiki` } });
  }
  if ((m = path.match(/^\/wiki\/api\/v2\/pages\/(\d+)$/)) && init?.method === 'PUT') {
    const b = JSON.parse(init.body!);
    digestPages.set(m[1]!, { id: m[1]!, title: b.title, storage: b.body.value, version: b.version.number });
    return ok({ id: m[1], _links: { webui: `/spaces/SRE/pages/${m[1]}`, base: `${SITE}/wiki` } });
  }
  if ((m = path.match(/^\/wiki\/api\/v2\/pages\/(\d+)/))) {
    const p = pages.get(m[1]!)!;
    return ok({ id: m[1], title: p.title, spaceId: '9', body: { storage: { value: p.storage } }, labels: { results: p.labels.map((name) => ({ name })) }, _links: { webui: `/spaces/SRE/pages/${m[1]}`, base: `${SITE}/wiki` } });
  }
  if (path.startsWith('/wiki/api/v2/spaces/9')) return ok({ key: 'SRE' });
  if (path.startsWith('/wiki/rest/api/content/search')) {
    const ids = searchIndex.lagging ? [] : [...pages.keys()];
    return ok({ results: ids.map((id) => ({ id })), size: ids.length });
  }
  throw new Error(`unhandled Confluence ${path}`);
}

vi.mock('@forge/api', () => {
  const route = (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), '');
  const asApp = () => {
    if (appBlocked.on) throw new Error('asApp is not allowed for MCP-invoked actions');
    return {
      requestJira: async (path: string, init?: any) => jiraHandler(path, init),
      requestConfluence: async (path: string, init?: any) => confluenceHandler(path, init),
    };
  };
  const asUser = () => ({
    requestJira: async (path: string) => {
      const m = path.match(/^\/rest\/api\/3\/(?:issue|project)\/([A-Z0-9_-]+)/);
      const key = m?.[1] ?? '';
      if (userDenied.has(key) || userDenied.has(key.split('-')[0]!)) return notFound();
      if (path.startsWith('/rest/api/3/project/')) return ok({ key });
      return issues.has(key) ? ok({ key }) : notFound();
    },
  });
  const fetch = async (url: string) => {
    let m: RegExpMatchArray | null;
    if ((m = url.match(/pulls\/(\d+)$/))) return prs.has(Number(m[1])) ? ok(prs.get(Number(m[1]))) : notFound();
    if (url.includes('/deployments?')) return ok([...deployments].reverse().map((d) => ({ id: d.id, sha: d.sha, environment: 'production' })));
    if ((m = url.match(/deployments\/(\d+)\/statuses/))) {
      const d = deployments.find((x) => x.id === Number(m![1]))!;
      return ok([{ state: d.state, created_at: d.created_at, environment_url: 'https://shop.example' }]);
    }
    if ((m = url.match(/compare\/(\w+)\.\.\.(\w+)$/))) {
      const [fix, deployed] = [m[1]!, m[2]!];
      return ok({ status: fix === deployed ? 'identical' : (ancestry.get(deployed) ?? []).includes(fix) ? 'ahead' : 'diverged' });
    }
    return notFound();
  };
  const privacy = {
    reportPersonalData: async (accounts: { accountId: string; updatedAt: string }[]) => {
      reportedAccounts.push(accounts);
      return accounts.filter((a) => closedAccounts.has(a.accountId)).map((a) => ({ accountId: a.accountId, status: 'closed' }));
    },
  };
  return { default: { asApp, asUser, fetch }, asApp, asUser, route, fetch, privacy };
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
  issueLinks.length = 0; digestPages.clear(); deployments.length = 0; ancestry.clear();
  userDenied.clear(); appBlocked.on = false; versions.length = 0; searchIndex.lagging = false; closedAccounts.clear(); reportedAccounts.length = 0;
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
    expect(await core.dailyCheck()).toEqual({ refreshed: 8, nudged: 4, escalated: 0 });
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

describe('add-ons against the fake site', () => {
  it('1: a recurrence of an incident whose fixes were verified flags them, and dismissing unflags', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const triggers = await import('../src/backend/triggers');
    const { handler } = await import('../src/backend/resolvers');
    const storage = await import('../src/backend/storage');
    const call = (functionKey: string, payload: unknown) => (handler as any)({ call: { functionKey, payload }, context: {} });
    await core.syncAll();
    makeIssue('INC-8', { summary: 'Customers charged twice after retry', description: adf('Duplicate charge when the app retried a purchase.'), components: [{ name: 'payments-api' }], labels: ['idempotency', 'retry'] });
    await triggers.onIssueCreated({ issue: { key: 'INC-8' } });
    expect(comments).toHaveLength(1);
    const text = JSON.stringify(comments[0]!.body);
    expect(text).toContain('verified, yet the failure looks like it came back');
    expect(text).toContain('ENG-44');
    expect((await storage.getAction('ENG-44'))!.recurredIn).toEqual(['INC-8']);
    expect((await call('getDashboardStats', {})).data.ineffectiveFixCount).toBe(1);
    expect((await call('listActionItems', { ineffective: true })).data.map((a: any) => a.key)).toEqual(['ENG-44']);

    await call('setMatchFeedback', { newIncidentKey: 'INC-8', pastIncidentKey: 'INC-4', feedback: 'dismissed' });
    expect((await storage.getAction('ENG-44'))!.recurredIn).toEqual([]);
    expect((await call('getDashboardStats', {})).data.ineffectiveFixCount).toBe(0);
  });

  it('2: a merged PR that reached production counts as released without a Jira release', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    makeIssue('ENG-90', { summary: 'Cap retries', labels: ['postmortem-action'], status: { name: 'Done', statusCategory: { key: 'done' } } });
    prs.set(900, { state: 'closed', merged: true, merged_at: '2026-12-01T00:00:00Z', merge_commit_sha: 'fix1' } as any);
    remoteLinks.set('ENG-90', ['https://github.com/shopline/platform/pull/900']);
    expect((await core.refreshActionItem('ENG-90')).stage).toBe('MERGED');
    deployments.push({ id: 1, sha: 'old0', state: 'success', created_at: '2026-11-20T00:00:00Z' });
    deployments.push({ id: 2, sha: 'dep2', state: 'success', created_at: '2026-12-03T00:00:00Z' });
    deployments.push({ id: 3, sha: 'dep3', state: 'success', created_at: '2026-12-10T00:00:00Z' });
    ancestry.set('dep2', ['fix1']).set('dep3', ['fix1', 'dep2']);
    const a = await core.refreshActionItem('ENG-90');
    expect(a.stage).toBe('RELEASED');
    expect(a.deployment).toMatchObject({ sha: 'dep2', environment: 'production' }); // the first deploy that shipped it
    expect(a.evidence.map((e) => e.detail)).toContain('Deployed to production on 3 Dec');
  });

  it('5: the daily check escalates once, after the wait', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const storage = await import('../src/backend/storage');
    await storage.setConfig({ ...DEFAULT_CONFIG, escalationDays: 3, escalationByService: { 'payments-api': ['acc-pay-lead'] } });
    await core.syncAll();
    expect(await core.dailyCheck()).toEqual({ refreshed: 8, nudged: 4, escalated: 0 });
    vi.setSystemTime(new Date('2026-12-24T10:00:00Z'));
    const r = await core.dailyCheck();
    expect(r.escalated).toBe(2); // ENG-41 and ENG-42 are payments-api; the others have no contacts
    const esc = comments.filter((c) => JSON.stringify(c.body).includes('Escalation'));
    expect(esc.map((c) => c.key).sort()).toEqual(['ENG-41', 'ENG-42']);
    expect(JSON.stringify(esc[0]!.body)).toContain('acc-pay-lead');
    expect((await core.dailyCheck()).escalated).toBe(0);
  });

  it('6: the weekly digest creates the page, then updates it', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    await core.syncAll();
    const first = await core.publishDigest();
    expect(first).toMatchObject({ created: true, title: 'Nexora reliability digest — week of 21 Dec 2026' });
    expect(digestPages.get(first!.pageId)!.storage).toContain('Fixes at risk');
    const again = await core.publishDigest();
    expect(again).toMatchObject({ created: false, pageId: first!.pageId });
    expect(digestPages.get(first!.pageId)!.version).toBe(2);
  });

  it('7: a PagerDuty webhook creates a matched, alerted incident once', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const { incidentWebhook } = await import('../src/backend/webhook');
    await core.syncAll();
    process.env.NEXORA_WEBHOOK_SECRET = 's3cret';
    const body = JSON.stringify({ event: { event_type: 'incident.triggered', data: { id: 'PD1', title: 'Checkout requests timing out at peak', service: { summary: 'payments-api' }, urgency: 'high' } } });
    expect((await incidentWebhook({ method: 'POST', body, queryParameters: { secret: ['nope'] } })).statusCode).toBe(401);
    const res = await incidentWebhook({ method: 'POST', body, queryParameters: { secret: ['s3cret'] } });
    expect(res.statusCode).toBe(201);
    const out = JSON.parse(res.body);
    expect(out).toMatchObject({ issueKey: 'INC-7', created: true });
    const inc = issues.get('INC-7')!;
    expect(inc.fields.components).toEqual([{ name: 'payments-api' }]);
    expect(inc.fields.labels).toEqual(['sev2', 'source-pagerduty']);
    expect(out.matches).toBe(1); // same service and near-identical wording: 0.45 + text clears 0.5
    expect(comments.map((c) => c.key)).toEqual(['INC-7']);
    const again = JSON.parse((await incidentWebhook({ method: 'POST', body, queryParameters: { secret: ['s3cret'] } })).body);
    expect(again).toMatchObject({ issueKey: 'INC-7', created: false });
    const ignored = await incidentWebhook({ method: 'POST', body: JSON.stringify({ event: { event_type: 'incident.resolved', data: {} } }), queryParameters: { secret: ['s3cret'] } });
    expect(ignored.statusCode).toBe(202);
    delete process.env.NEXORA_WEBHOOK_SECRET;
  });

  it('7: an Opsgenie alert with symptom tags matches and alerts', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const { createFromExternal } = await import('../src/backend/webhook');
    const { normalizeIncident } = await import('../src/backend/services/sources');
    await core.syncAll();
    const ext = normalizeIncident({ action: 'Create', alert: { alertId: 'og1', message: 'Checkout timeouts, DB pool saturated', tags: ['service:payments-api', 'timeout', 'db-pool'], priority: 'P1' } })!;
    const r = await createFromExternal(ext);
    expect(r).toMatchObject({ created: true, matches: 1 });
    expect(comments.map((c) => c.key)).toEqual([r.issueKey]);
  });

  it('8 and 9: trends, then drafts approved into linked action items', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const storage = await import('../src/backend/storage');
    const { handler } = await import('../src/backend/resolvers');
    const call = (functionKey: string, payload: unknown) => (handler as any)({ call: { functionKey, payload }, context: {} });
    await core.syncAll();
    const trends = await call('getTrends', { months: 12 });
    expect(trends.ok).toBe(true);
    expect(trends.data.services.map((s: any) => s.service).sort()).toEqual(['auth-service', 'notifications-worker', 'payments-api']);
    expect((await call('getTrends', { months: 99 })).error.code).toBe('INVALID_INPUT');

    const drafts = (await call('draftActionItems', { issueKey: 'INC-3' })).data;
    expect(drafts.length).toBeGreaterThanOrEqual(2);
    const created = await call('createActionItems', { issueKey: 'INC-3', drafts: drafts.slice(0, 2) });
    expect(created.ok).toBe(true);
    const keys = created.data.map((a: any) => a.key);
    expect(keys).toEqual(['ENG-53', 'ENG-54']);
    expect(created.data.every((a: any) => a.stage === 'OPEN' && a.incidentKey === 'INC-3')).toBe(true);
    expect(issueLinks).toEqual([['INC-3', 'ENG-53'], ['INC-3', 'ENG-54']]);
    expect((await storage.getIncident('INC-3'))!.actionItemKeys).toEqual(['ENG-41', 'ENG-42', 'ENG-53', 'ENG-54']);
    expect((await call('createActionItems', { issueKey: 'INC-3', drafts: [{ title: '', dueInDays: 5 }] })).error.code).toBe('INVALID_INPUT');
  });

  it('settings validate the add-on fields', async () => {
    const { handler } = await import('../src/backend/resolvers');
    const call = (functionKey: string, payload: unknown) => (handler as any)({ call: { functionKey, payload }, context: {} });
    expect((await call('saveConfig', { ...DEFAULT_CONFIG, escalationDays: 0 })).error.message).toContain('escalationDays');
    expect((await call('saveConfig', { ...DEFAULT_CONFIG, escalationAccountIds: ['<script>'] })).error.message).toContain('escalationAccountIds');
    const ok = await call('saveConfig', { ...DEFAULT_CONFIG, escalationByService: { ' Payments-API ': ['557058:abc-123'] }, semanticMatching: true });
    expect(ok.data).toMatchObject({ escalationByService: { 'payments-api': ['557058:abc-123'] }, semanticMatching: true, digestEnabled: true });
  });
});

describe('MCP tools (add-on 10)', () => {
  const ready = async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    await core.syncAll();
    makeIssue('INC-7', { summary: DEMO_INCIDENT.summary, description: adf(DEMO_INCIDENT.description), components: DEMO_INCIDENT.services.map((name) => ({ name })), labels: [...DEMO_INCIDENT.symptoms, 'sev2'] });
    await core.ingestIncident('INC-7');
    appBlocked.on = true; // from here on, any asApp call fails like it does on the platform
    return import('../src/backend/mcp');
  };

  it('answer as text without calling Jira as the app', async () => {
    const mcp = await ready();
    const similar = await mcp.mcpFindSimilar({ issueKey: 'inc-7' });
    expect(similar).toContain('INC-7 looks like 1 past incident');
    expect(similar).toContain('[INC-3](https://shopline.atlassian.net/browse/INC-3)');
    expect(similar).toContain('ENG-41');
    const status = await mcp.mcpFixStatus({ issueKey: 'INC-3' });
    expect(status).toMatch(/0 of 2 fixes are verified/);
    expect(status.indexOf('ENG-41')).toBeLessThan(status.indexOf('ENG-42'));
    expect(status).toContain('Done in Jira, but no merged PR');
    const open = await mcp.mcpUnverifiedFixes({ service: 'payments-api' });
    expect(open).toMatch(/^2 fixes have no evidence of shipping for payments-api/);
    const trends = await mcp.mcpTrends({ months: 12 });
    expect(trends).toContain('| payments-api |');
    const drafts = await mcp.mcpDraftActions({ issueKey: 'INC-7' });
    expect(drafts).toMatch(/^Suggested action items for INC-7. Nothing was created/);
  });

  it('show only what the caller can open in Jira', async () => {
    const mcp = await ready();
    userDenied.add('INC-3');
    expect(await mcp.mcpFindSimilar({ issueKey: 'INC-7' })).toMatch(/No past incident looks like INC-7.*1 more match is in issues you can't open/);
    expect(await mcp.mcpFixStatus({ issueKey: 'INC-3' })).toBe("I can't find INC-3, or you don't have access to it in Jira.");
    userDenied.clear();
    userDenied.add('ENG-41');
    const status = await mcp.mcpFixStatus({ issueKey: 'INC-3' });
    expect(status).not.toContain('ENG-41');
    expect(status).toContain("1 more fix is in issues you can't open.");
    userDenied.add('ENG');
    expect(await mcp.mcpUnverifiedFixes({})).toBe("You don't have access to the ENG project in Jira.");
  });

  it('explain bad input and untracked incidents', async () => {
    const mcp = await ready();
    expect(await mcp.mcpFixStatus({ issueKey: 'hello' })).toBe('Give me an incident key, such as INC-3.');
    makeIssue('INC-99', { summary: 'New one' });
    expect(await mcp.mcpFindSimilar({ issueKey: 'INC-99' })).toMatch(/^Nexora has not tracked INC-99 yet/);
  });
});

describe('personal data (Marketplace privacy rules)', () => {
  it('reports stored accounts weekly and scrubs closed ones', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const storage = await import('../src/backend/storage');
    await core.syncAll();
    const cfg = (await storage.getConfig())!;
    await storage.setConfig({ ...cfg, escalationAccountIds: ['acc-manager', 'acc-gone'], escalationByService: { 'payments-api': ['acc-gone'] } });
    closedAccounts.add('acc-priya').add('acc-gone');
    const { weeklyDigest } = await import('../src/backend/triggers');
    await weeklyDigest();
    expect(reportedAccounts[0]!.map((a) => a.accountId).sort()).toEqual(['acc-gone', 'acc-manager', 'acc-priya']);
    const actions = await storage.listActionsStored();
    expect(actions.every((a) => !a.ownerAccountId && !a.ownerName)).toBe(true);
    const after = (await storage.getConfig())!;
    expect(after.escalationAccountIds).toEqual(['acc-manager']);
    expect(after.escalationByService).toEqual({});
  });
});

describe('resolver guards', () => {
  it('Check now on a fix issue does not ingest it as an incident', async () => {
    await flowSeed();
    const core = await import('../src/backend/services/core');
    const storage = await import('../src/backend/storage');
    await core.syncAll();
    const { handler } = await import('../src/backend/resolvers');
    const call = (functionKey: string, payload: unknown) => (handler as any)({ call: { functionKey, payload }, context: {} });
    expect((await call('runMatch', { issueKey: 'ENG-41' })).error).toEqual({
      code: 'INVALID_INPUT',
      message: 'ENG-41 is not in the incident project INC. Nexora checks incidents only.',
    });
    expect((await call('draftActionItems', { issueKey: 'ENG-41' })).error.code).toBe('INVALID_INPUT');
    expect((await storage.listIncidentsStored()).map((i) => i.key)).not.toContain('ENG-41');
    expect((await call('runMatch', { issueKey: 'inc-3' })).ok).toBe(true);
  });
});

describe('new site', () => {
  it('finds postmortems even before Confluence search has indexed them', async () => {
    await flowSeed();
    searchIndex.lagging = true;
    const core = await import('../src/backend/services/core');
    const r = await core.syncAll();
    expect(r).toEqual({ incidents: 6, postmortems: 6, actions: 11 });
  });
});

describe('Load demo data (Settings)', () => {
  it('builds the demo in resumable steps, links demo PRs, then syncs like the seed script', async () => {
    const { setConfig } = await import('../src/backend/storage');
    const config = { ...DEFAULT_CONFIG, prRepo: 'shopline/platform' };
    await setConfig(config);
    const demo = await import('../src/backend/services/demo');
    let t = 0;
    const now = () => (t += 1000); // every call "takes" a second, so a step stops after ~15
    let steps = 0;
    let p;
    do {
      p = await demo.loadDemoStep(config, 'acc-judge', now);
      steps++;
    } while (!p.done && steps < 20);
    expect(p.done).toBe(true);
    expect(steps).toBeGreaterThan(1);
    expect(p.counts).toEqual({ fixes: 11, incidents: 6, pages: 6 });
    expect(versions.map((v) => v.name)).toEqual(['2026.11', '2027.01']);
    // A second run makes nothing new.
    expect((await demo.loadDemoStep(config, 'acc-judge')).created).toEqual([]);
    const core = await import('../src/backend/services/core');
    expect(await core.syncAll()).toEqual({ incidents: 6, postmortems: 6, actions: 11 });
    const stats = await core.computeStats();
    expect(stats.actionsByStage.CLOSED_NO_EVIDENCE).toBeGreaterThan(0);
  });
});
