/**
 * Fills an Atlassian site with the ShopLine demo data from src/shared/seed-data.ts:
 * versions and components, 11 action items in ENG, 6 incidents in INC, 6 postmortem
 * pages in the SRE space, and (optionally) the demo PRs in a GitHub repo.
 *
 * Run from the project folder:  npm run seed
 * Settings come from .env (copy .env.example). Safe to re-run: what it already made,
 * recorded in scripts/.seed-state.json, is skipped.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEMO_INCIDENT,
  RELEASED_VERSION,
  SEED_ACTIONS,
  SEED_INCIDENTS,
  SEED_SERVICES,
  UNRELEASED_VERSION,
  dueDateFrom,
  type SeedAction,
} from '../src/shared/seed-data';
import { DEFAULT_CONFIG } from '../src/shared/types';

const root = join(__dirname, '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

const env = (name: string, fallback?: string): string => {
  const v = process.env[name]?.trim() || fallback;
  if (!v) fail(`Set ${name} in .env (see .env.example).`);
  return v;
};
function fail(msg: string): never {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

const SITE = env('ATLASSIAN_SITE').replace(/\/+$/, '');
const AUTH = 'Basic ' + Buffer.from(`${env('ATLASSIAN_EMAIL')}:${env('ATLASSIAN_API_TOKEN')}`).toString('base64');
const INC = env('INCIDENT_PROJECT', DEFAULT_CONFIG.incidentProjectKey);
const ENG = env('ACTION_PROJECT', DEFAULT_CONFIG.actionProjectKey);
const SPACE = env('POSTMORTEM_SPACE', DEFAULT_CONFIG.postmortemSpaceKey);
const REPO = process.env.GITHUB_REPO?.trim() ?? '';
const GH_TOKEN = process.env.GITHUB_SEED_TOKEN?.trim() ?? '';

const statePath = join(__dirname, '.seed-state.json');
interface State { keys: Record<string, string>; prs: Record<string, string>; pages: Record<string, string>; linked?: Record<string, boolean> }
const state: State = existsSync(statePath)
  ? JSON.parse(readFileSync(statePath, 'utf8'))
  : { keys: {}, prs: {}, pages: {} };
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));

// ---------- HTTP helpers ----------
async function atl<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${SITE}${path}`, {
    method,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}
async function gh<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      ...(GH_TOKEN ? { Authorization: `Bearer ${GH_TOKEN}` } : {}),
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'nexora-seed',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`GitHub ${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}
const adf = (...paragraphs: string[]) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
});
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- Steps ----------
async function checkProjects() {
  for (const key of [INC, ENG]) {
    await atl('GET', `/rest/api/3/project/${key}`).catch(() =>
      fail(`Jira project ${key} was not found. Create it first (README, step 2).`),
    );
  }
}

async function issueTypeId(project: string, preferred: string[]): Promise<string> {
  const res = await atl<{ issueTypes?: { id: string; name: string }[]; values?: { id: string; name: string }[] }>(
    'GET',
    `/rest/api/3/issue/createmeta/${project}/issuetypes`,
  );
  const types = res.issueTypes ?? res.values ?? [];
  for (const name of preferred) {
    const t = types.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (t) return t.id;
  }
  if (!types[0]) fail(`Project ${project} has no issue types I can create.`);
  return types[0].id;
}

async function ensureComponents() {
  const existing = await atl<{ name: string }[]>('GET', `/rest/api/3/project/${INC}/components`);
  for (const name of SEED_SERVICES) {
    if (existing.some((c) => c.name === name)) continue;
    await atl('POST', '/rest/api/3/component', { project: INC, name });
    console.log(`  component ${name}`);
  }
}

async function ensureVersions(): Promise<Record<string, string>> {
  const project = await atl<{ id: string }>('GET', `/rest/api/3/project/${ENG}`);
  const existing = await atl<{ id: string; name: string }[]>('GET', `/rest/api/3/project/${ENG}/versions`);
  const ids: Record<string, string> = {};
  for (const [name, released] of [[RELEASED_VERSION, true], [UNRELEASED_VERSION, false]] as const) {
    let v = existing.find((x) => x.name === name);
    if (!v) {
      v = await atl('POST', '/rest/api/3/version', {
        name,
        projectId: Number(project.id),
        released,
        ...(released ? { releaseDate: dueDateFrom(new Date(), -30) } : {}),
      });
      console.log(`  version ${name}${released ? ' (released)' : ''}`);
    }
    ids[name] = v!.id;
  }
  return ids;
}

async function ensurePr(a: SeedAction): Promise<string | undefined> {
  if (!a.pr) return undefined;
  if (state.prs[a.key]) return state.prs[a.key];
  if (!REPO) return undefined;
  const branch = `nexora-demo/${a.key.toLowerCase()}`;
  const [owner] = REPO.split('/');
  // A public demo repo whose PRs already exist needs no token: just find them by branch.
  const existing = await gh<{ html_url: string }[]>('GET', `/repos/${REPO}/pulls?state=all&head=${owner}:${branch}`);
  if (existing[0]) return (state.prs[a.key] = existing[0].html_url);
  if (!GH_TOKEN) return undefined;
  const repo = await gh<{ default_branch: string }>('GET', `/repos/${REPO}`);

  const base = await gh<{ object: { sha: string } }>('GET', `/repos/${REPO}/git/ref/heads/${repo.default_branch}`);
  await gh('POST', `/repos/${REPO}/git/refs`, { ref: `refs/heads/${branch}`, sha: base.object.sha }).catch(() => undefined);
  await gh('PUT', `/repos/${REPO}/contents/fixes/${a.key.toLowerCase()}.md`, {
    message: `${a.key}: ${a.title}`,
    branch,
    content: Buffer.from(`# ${a.title}\n\nDemo fix for ${a.key} (postmortem of ${a.incidentKey}).\n`).toString('base64'),
  });
  const pr = await gh<{ number: number; html_url: string }>('POST', `/repos/${REPO}/pulls`, {
    title: `${a.key}: ${a.title}`,
    head: branch,
    base: repo.default_branch,
    body: `Postmortem action ${a.key} from ${a.incidentKey}. Created by the Nexora demo seed.`,
  });
  if (a.pr === 'merged') await gh('PUT', `/repos/${REPO}/pulls/${pr.number}/merge`, { merge_method: 'squash' });
  console.log(`  PR #${pr.number} for ${a.key} (${a.pr})`);
  return (state.prs[a.key] = pr.html_url);
}

async function linkPr(seedKey: string, issueKey: string, prUrl: string) {
  await atl('POST', `/rest/api/3/issue/${issueKey}/remotelink`, {
    object: { url: prUrl, title: `Pull request ${prUrl.split('/').pop()}` },
  });
  (state.linked ??= {})[seedKey] = true;
  save();
}

async function transitionToDone(key: string) {
  const { transitions } = await atl<{ transitions: { id: string; to: { statusCategory: { key: string } } }[] }>(
    'GET',
    `/rest/api/3/issue/${key}/transitions`,
  );
  const done = transitions.find((t) => t.to.statusCategory.key === 'done');
  if (!done) fail(`No transition to Done for ${key}. Check the ENG workflow.`);
  await atl('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: done.id } });
}

async function createActions(me: string, versionIds: Record<string, string>) {
  const typeId = await issueTypeId(ENG, ['Task', 'Story']);
  const today = new Date();
  for (const a of SEED_ACTIONS) {
    if (state.keys[a.key]) {
      // Re-run after adding GITHUB_REPO and GITHUB_SEED_TOKEN: give earlier issues their demo PR now.
      if (a.pr && !state.linked?.[a.key]) {
        const url = await ensurePr(a);
        if (url) {
          await linkPr(a.key, state.keys[a.key]!, url);
          console.log(`  ${state.keys[a.key]} ← ${a.key} now linked to ${url}`);
        }
      }
      continue;
    }
    const prUrl = await ensurePr(a);
    if (a.pr && !prUrl) console.warn(`  ! ${a.key}: no demo PR found, so it will land as CLOSED_NO_EVIDENCE`);
    const labels = [DEFAULT_CONFIG.actionLabel, ...(a.verified ? ['verified'] : [])];
    const fv = a.fixVersion === 'released' ? RELEASED_VERSION : a.fixVersion === 'unreleased' ? UNRELEASED_VERSION : undefined;
    const created = await atl<{ key: string }>('POST', '/rest/api/3/issue', {
      fields: {
        project: { key: ENG },
        issuetype: { id: typeId },
        summary: a.title,
        description: adf(`Postmortem action from ${a.incidentKey} (seed ref ${a.key}).`),
        labels,
        assignee: { accountId: me },
        ...(a.dueInDays !== undefined ? { duedate: dueDateFrom(today, a.dueInDays) } : {}),
        ...(fv ? { fixVersions: [{ id: versionIds[fv] }] } : {}),
      },
    });
    state.keys[a.key] = created.key;
    save();
    if (prUrl) await linkPr(a.key, created.key, prUrl);
    if (a.done) await transitionToDone(created.key);
    console.log(`  ${created.key} ← ${a.key} ${a.title} (expect ${a.expectedStage})`);
  }
}

async function createIncidents() {
  const typeId = await issueTypeId(INC, ['Incident', 'Bug', 'Task']);
  for (const s of SEED_INCIDENTS) {
    if (state.keys[s.key]) continue;
    const created = await atl<{ key: string }>('POST', '/rest/api/3/issue', {
      fields: {
        project: { key: INC },
        issuetype: { id: typeId },
        summary: s.summary,
        description: adf(s.description),
        components: s.services.map((name) => ({ name })),
        labels: [...s.symptoms, s.severity.toLowerCase()],
      },
    });
    state.keys[s.key] = created.key;
    save();
    console.log(`  ${created.key} ← ${s.key} ${s.summary}`);
  }
}

async function createPostmortems() {
  const spaces = await atl<{ results: { id: string }[] }>('GET', `/wiki/api/v2/spaces?keys=${SPACE}`);
  const spaceId = spaces.results[0]?.id ?? fail(`Confluence space ${SPACE} was not found. Create it first (README, step 2).`);
  for (const s of SEED_INCIDENTS) {
    if (state.pages[s.key]) continue;
    const incKey = state.keys[s.key]!;
    const actionKeys = s.actionKeys.map((k) => state.keys[k]!);
    const link = (k: string) =>
      `<ac:structured-macro ac:name="jira" ac:schema-version="1"><ac:parameter ac:name="key">${k}</ac:parameter></ac:structured-macro>`;
    const storage = [
      '<table><tbody>',
      `<tr><th><p>Incident</p></th><td><p>${link(incKey)}</p></td></tr>`,
      `<tr><th><p>Services</p></th><td><p>${esc(s.services.join(', '))}</p></td></tr>`,
      `<tr><th><p>Root cause</p></th><td><p>${esc(s.rootCause)}</p></td></tr>`,
      '</tbody></table>',
      '<h2>Summary</h2>',
      `<p>${esc(s.description)}</p>`,
      '<h2>Action items</h2>',
      `<ul>${actionKeys.map((k, i) => `<li><p>${link(k)} ${esc(SEED_ACTIONS.find((a) => a.key === s.actionKeys[i])!.title)}</p></li>`).join('')}</ul>`,
    ].join('');
    const title = s.postmortemTitle.replace(s.key, incKey);
    const page = await atl<{ id: string }>('POST', '/wiki/api/v2/pages', {
      spaceId,
      status: 'current',
      title,
      body: { representation: 'storage', value: storage },
    });
    await atl('POST', `/wiki/rest/api/content/${page.id}/label`, [{ prefix: 'global', name: DEFAULT_CONFIG.postmortemLabel }]);
    // Labels can't be set on create, so save the page once more: the "page updated" event
    // then reaches Nexora with the postmortem label in place.
    await atl('PUT', `/wiki/api/v2/pages/${page.id}`, {
      id: page.id,
      status: 'current',
      title,
      body: { representation: 'storage', value: storage },
      version: { number: 2, message: 'Nexora seed: labelled as postmortem' },
    });
    state.pages[s.key] = page.id;
    save();
    console.log(`  page ${page.id}: ${title}`);
  }
}

async function main() {
  console.log(`Seeding ${SITE}  (incidents ${INC}, actions ${ENG}, space ${SPACE}${REPO ? `, repo ${REPO}` : ''})`);
  if (!REPO) console.warn('! GITHUB_REPO is not set, so no demo PRs will be linked.');
  else if (!GH_TOKEN) console.warn('! GITHUB_SEED_TOKEN is not set: existing demo PRs are linked, but none are created.');
  await checkProjects();
  const me = (await atl<{ accountId: string }>('GET', '/rest/api/3/myself')).accountId;

  console.log('\n1/4 Components and versions');
  await ensureComponents();
  const versions = await ensureVersions();
  console.log('\n2/4 Action items (and demo PRs)');
  await createActions(me, versions);
  console.log('\n3/4 Past incidents');
  await createIncidents();
  console.log('\n4/4 Postmortem pages');
  await createPostmortems();
  save();

  const overrides: Record<string, string> = {};
  if (INC !== DEFAULT_CONFIG.incidentProjectKey) overrides.incidentProjectKey = INC;
  if (ENG !== DEFAULT_CONFIG.actionProjectKey) overrides.actionProjectKey = ENG;
  if (SPACE !== DEFAULT_CONFIG.postmortemSpaceKey) overrides.postmortemSpaceKey = SPACE;
  if (REPO) overrides.prRepo = REPO;
  const configArg = Object.keys(overrides).length
    ? `"${JSON.stringify(overrides).replace(/"/g, '\\"')}"`
    : 'default';
  console.log('\nDone. Key mapping (contract → your site):');
  for (const [ref, real] of Object.entries(state.keys)) console.log(`  ${ref.padEnd(7)} → ${real}`);
  console.log('\nNext:');
  console.log('  1. Give the app its config (once per environment):');
  console.log(`     forge variables set NEXORA_CONFIG ${configArg}`);
  console.log('  2. If the app was installed before seeding, Nexora has already picked all of this up.');
  console.log('     If not, press "Sync now" on the Nexora settings page (or save each postmortem page once).');
  console.log(`  3. Demo: create an incident in ${INC}: "${DEMO_INCIDENT.summary}", component ${DEMO_INCIDENT.services[0]}, labels ${DEMO_INCIDENT.symptoms.join(' and ')}.`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
