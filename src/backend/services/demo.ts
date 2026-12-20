// "Load demo data" from the Settings page, so judges and new users can try Nexora without the
// command-line seed script. It writes the same ShopLine story as scripts/seed.ts: components and
// versions, 11 postmortem fixes in the action project, 6 past incidents, and 6 labelled postmortem
// pages. Forge functions have a time limit, so it works in resumable steps: each call does as much
// as fits in a time budget, remembers what it made in storage, and says whether more is left.
import api, { fetch, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import type { AppConfig } from '../../shared/types';
import {
  RELEASED_VERSION,
  SEED_ACTIONS,
  SEED_INCIDENTS,
  SEED_SERVICES,
  UNRELEASED_VERSION,
  dueDateFrom,
  type SeedAction,
} from '../../shared/seed-data';
import { AppError, UpstreamError } from '../errors';

export interface DemoState {
  keys: Record<string, string>; // seed key (ENG-41) -> key on this site (ENG-5)
  pages: Record<string, string>; // seed incident key -> Confluence page id
  versions?: Record<string, string>;
  components?: boolean;
  linked?: Record<string, boolean>; // seed action key -> demo PR linked
}

export interface DemoProgress {
  done: boolean;
  created: string[]; // what this call made, for the progress list
  counts: { fixes: number; incidents: number; pages: number };
}

const STATE_KEY = 'demo:state';
const BUDGET_MS = 15_000;

type Res = { ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> };
async function ok<T>(res: Res, what: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    if (res.status === 403 || res.status === 401) {
      throw new UpstreamError(`Nexora is not allowed to ${what} (${res.status}). Check that the app can see the project or space.`, res.status);
    }
    throw new UpstreamError(`Could not ${what}: ${res.status} ${body}`, res.status);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const jsonInit = (method: string, body: unknown) => ({
  method,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const adf = (text: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---- Checks ----

async function requireProject(key: string): Promise<string> {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${key}`);
  if (res.status === 404) throw new AppError('NOT_FOUND', `Jira project ${key} was not found. Create a company-managed project with key ${key}, or change the key in these settings.`);
  return (await ok<{ id: string }>(res, `read project ${key}`)).id;
}

async function requireSpace(key: string): Promise<string> {
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${key}`);
  const id = (await ok<{ results: { id: string }[] }>(res, `find space ${key}`)).results[0]?.id;
  if (!id) throw new AppError('NOT_FOUND', `Confluence space ${key} was not found. Create a space with key ${key}, or change the key in these settings.`);
  return id;
}

async function issueTypeId(project: string, preferred: string[]): Promise<string> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${project}/issuetypes`);
  const body = await ok<{ issueTypes?: { id: string; name: string }[]; values?: { id: string; name: string }[] }>(res, `read issue types of ${project}`);
  const types = body.issueTypes ?? body.values ?? [];
  for (const name of preferred) {
    const t = types.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (t) return t.id;
  }
  if (!types[0]) throw new AppError('INVALID_INPUT', `Project ${project} has no issue types Nexora can create.`);
  return types[0].id;
}

// ---- Steps ----

async function ensureComponents(inc: string, created: string[]) {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${inc}/components`);
  const existing = await ok<{ name: string }[]>(res, `read components of ${inc}`);
  for (const name of SEED_SERVICES) {
    if (existing.some((c) => c.name === name)) continue;
    await ok(await api.asApp().requestJira(route`/rest/api/3/component`, jsonInit('POST', { project: inc, name })), `create component ${name}`);
    created.push(`Component ${name}`);
  }
}

async function ensureVersions(eng: string, projectId: string, created: string[]): Promise<Record<string, string>> {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${eng}/versions`);
  const existing = await ok<{ id: string; name: string }[]>(res, `read versions of ${eng}`);
  const ids: Record<string, string> = {};
  for (const [name, released] of [[RELEASED_VERSION, true], [UNRELEASED_VERSION, false]] as const) {
    let v = existing.find((x) => x.name === name);
    if (!v) {
      v = await ok<{ id: string; name: string }>(
        await api.asApp().requestJira(
          route`/rest/api/3/version`,
          jsonInit('POST', { name, projectId: Number(projectId), released, ...(released ? { releaseDate: dueDateFrom(new Date(), -30) } : {}) }),
        ),
        `create version ${name}`,
      );
      created.push(`Version ${name}${released ? ' (released)' : ''}`);
    }
    ids[name] = v.id;
  }
  return ids;
}

/** The demo PR for a fix, found by its branch name in the demo repo (made by scripts/seed.ts). */
export async function findDemoPr(repo: string, a: SeedAction): Promise<string | undefined> {
  if (!a.pr || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return undefined;
  const owner = repo.split('/')[0];
  const token = process.env.GITHUB_TOKEN;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/pulls?state=all&head=${encodeURIComponent(`${owner}:nexora-demo/${a.key.toLowerCase()}`)}`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'nexora-forge-app',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
    );
    if (!res.ok) return undefined;
    const prs = (await res.json()) as { html_url: string }[];
    return prs[0]?.html_url;
  } catch {
    return undefined;
  }
}

async function linkPr(issueKey: string, url: string) {
  await ok(
    await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/remotelink`,
      jsonInit('POST', { object: { url, title: `Pull request ${url.split('/').pop()}` } }),
    ),
    `link PR to ${issueKey}`,
  );
}

async function transitionToDone(key: string) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/transitions`);
  const { transitions } = await ok<{ transitions: { id: string; to: { statusCategory: { key: string } } }[] }>(res, `read transitions of ${key}`);
  const done = transitions.find((t) => t.to.statusCategory.key === 'done');
  if (!done) throw new AppError('INVALID_INPUT', `No transition to Done for ${key}. Check the workflow of that project.`);
  await ok(await api.asApp().requestJira(route`/rest/api/3/issue/${key}/transitions`, jsonInit('POST', { transition: { id: done.id } })), `move ${key} to Done`);
}

async function createFix(a: SeedAction, config: AppConfig, typeId: string, versions: Record<string, string>, ownerId: string | undefined) {
  const fv = a.fixVersion === 'released' ? RELEASED_VERSION : a.fixVersion === 'unreleased' ? UNRELEASED_VERSION : undefined;
  const created = await ok<{ key: string }>(
    await api.asApp().requestJira(
      route`/rest/api/3/issue`,
      jsonInit('POST', {
        fields: {
          project: { key: config.actionProjectKey },
          issuetype: { id: typeId },
          summary: a.title,
          description: adf(`Postmortem action from ${a.incidentKey} (Nexora demo ref ${a.key}).`),
          labels: [config.actionLabel, ...(a.verified ? ['verified'] : [])],
          ...(ownerId ? { assignee: { accountId: ownerId } } : {}),
          ...(a.dueInDays !== undefined ? { duedate: dueDateFrom(new Date(), a.dueInDays) } : {}),
          ...(fv ? { fixVersions: [{ id: versions[fv] }] } : {}),
        },
      }),
    ),
    `create fix ${a.title}`,
  );
  return created.key;
}

function postmortemStorage(incKey: string, s: (typeof SEED_INCIDENTS)[number], fixKeys: string[]): string {
  const jira = (k: string) => `<ac:structured-macro ac:name="jira" ac:schema-version="1"><ac:parameter ac:name="key">${k}</ac:parameter></ac:structured-macro>`;
  return [
    '<table><tbody>',
    `<tr><th><p>Incident</p></th><td><p>${jira(incKey)}</p></td></tr>`,
    `<tr><th><p>Services</p></th><td><p>${esc(s.services.join(', '))}</p></td></tr>`,
    `<tr><th><p>Root cause</p></th><td><p>${esc(s.rootCause)}</p></td></tr>`,
    '</tbody></table>',
    '<h2>Summary</h2>',
    `<p>${esc(s.description)}</p>`,
    '<h2>Action items</h2>',
    `<ul>${fixKeys.map((k, i) => `<li><p>${jira(k)} ${esc(SEED_ACTIONS.find((a) => a.key === s.actionKeys[i])!.title)}</p></li>`).join('')}</ul>`,
  ].join('');
}

async function createPage(spaceId: string, title: string, storage: string, label: string): Promise<string> {
  const page = await ok<{ id: string }>(
    await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, jsonInit('POST', { spaceId, status: 'current', title, body: { representation: 'storage', value: storage } })),
    `create page ${title}`,
  );
  await ok(
    await api.asApp().requestConfluence(route`/wiki/rest/api/content/${page.id}/label`, jsonInit('POST', [{ prefix: 'global', name: label }])),
    `label page ${title}`,
  );
  return page.id;
}

// ---- Entry point ----

export async function getDemoState(): Promise<DemoState> {
  return (await kvs.get<DemoState>(STATE_KEY)) ?? { keys: {}, pages: {} };
}

/**
 * One step of loading the demo. Call again while done is false. `ownerId` is the person who
 * pressed the button: they become the owner of the demo fixes.
 */
export async function loadDemoStep(config: AppConfig, ownerId: string | undefined, now = Date.now): Promise<DemoProgress> {
  const started = now();
  const out = () => now() - started > BUDGET_MS;
  const state = await getDemoState();
  const save = () => kvs.set(STATE_KEY, state);
  const created: string[] = [];

  await requireProject(config.incidentProjectKey);
  const engId = await requireProject(config.actionProjectKey);
  const spaceId = await requireSpace(config.postmortemSpaceKey);

  if (!state.components) {
    await ensureComponents(config.incidentProjectKey, created);
    state.components = true;
    await save();
  }
  if (!state.versions) {
    state.versions = await ensureVersions(config.actionProjectKey, engId, created);
    await save();
  }

  const fixType = SEED_ACTIONS.some((a) => !state.keys[a.key]) ? await issueTypeId(config.actionProjectKey, ['Task', 'Story']) : '';
  for (const a of SEED_ACTIONS) {
    if (state.keys[a.key]) continue;
    if (out()) return progress(state, false, created);
    const key = await createFix(a, config, fixType, state.versions, ownerId);
    state.keys[a.key] = key;
    await save();
    const pr = config.prRepo ? await findDemoPr(config.prRepo, a) : undefined;
    if (pr) {
      await linkPr(key, pr);
      (state.linked ??= {})[a.key] = true;
      await save();
    }
    if (a.done) await transitionToDone(key);
    created.push(`${key} ${a.title}`);
  }

  // Fixes made before the demo repo was set: link their PRs now.
  for (const a of SEED_ACTIONS) {
    if (!a.pr || state.linked?.[a.key] || !config.prRepo) continue;
    if (out()) return progress(state, false, created);
    const pr = await findDemoPr(config.prRepo, a);
    if (!pr) continue;
    await linkPr(state.keys[a.key]!, pr);
    (state.linked ??= {})[a.key] = true;
    await save();
    created.push(`${state.keys[a.key]} linked to ${pr}`);
  }

  const incType = SEED_INCIDENTS.some((s) => !state.keys[s.key]) ? await issueTypeId(config.incidentProjectKey, ['Incident', 'Bug', 'Task']) : '';
  for (const s of SEED_INCIDENTS) {
    if (state.keys[s.key]) continue;
    if (out()) return progress(state, false, created);
    const res = await ok<{ key: string }>(
      await api.asApp().requestJira(
        route`/rest/api/3/issue`,
        jsonInit('POST', {
          fields: {
            project: { key: config.incidentProjectKey },
            issuetype: { id: incType },
            summary: s.summary,
            description: adf(s.description),
            components: s.services.map((name) => ({ name })),
            labels: [...s.symptoms, s.severity.toLowerCase()],
          },
        }),
      ),
      `create incident ${s.summary}`,
    );
    state.keys[s.key] = res.key;
    await save();
    created.push(`${res.key} ${s.summary}`);
  }

  for (const s of SEED_INCIDENTS) {
    if (state.pages[s.key]) continue;
    if (out()) return progress(state, false, created);
    const incKey = state.keys[s.key]!;
    const title = s.postmortemTitle.replace(s.key, incKey);
    const id = await createPage(spaceId, title, postmortemStorage(incKey, s, s.actionKeys.map((k) => state.keys[k]!)), config.postmortemLabel);
    state.pages[s.key] = id;
    await save();
    created.push(`Postmortem page: ${title}`);
  }
  return progress(state, true, created);
}

function progress(state: DemoState, done: boolean, created: string[]): DemoProgress {
  return {
    done,
    created,
    counts: {
      fixes: SEED_ACTIONS.filter((a) => state.keys[a.key]).length,
      incidents: SEED_INCIDENTS.filter((s) => state.keys[s.key]).length,
      pages: Object.keys(state.pages).length,
    },
  };
}
