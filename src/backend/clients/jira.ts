import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { keys } from '../storage';
import { UpstreamError } from '../errors';

export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary: string;
    description?: unknown; // ADF
    components?: { name: string }[];
    labels?: string[];
    created: string;
    duedate?: string | null;
    status: { name: string; statusCategory: { key: string } };
    assignee?: { accountId: string; displayName: string } | null;
    fixVersions?: { name: string; released: boolean }[];
    resolutiondate?: string | null;
    project: { key: string };
    priority?: { name: string } | null;
  };
}

export const ISSUE_FIELDS = 'summary,description,components,labels,created,duedate,status,assignee,fixVersions,project,priority,resolutiondate';

async function json<T>(res: Response | { ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }, what: string): Promise<T> {
  if (!res.ok) throw new UpstreamError(`Jira ${what} failed with ${res.status}: ${(await res.text()).slice(0, 200)}`, res.status);
  return (await res.json()) as T;
}

export async function getIssue(key: string): Promise<JiraIssue> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=${ISSUE_FIELDS}`);
  return json<JiraIssue>(res, `get issue ${key}`);
}

export async function getRemoteLinkUrls(key: string): Promise<string[]> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/remotelink`);
  const links = await json<{ object?: { url?: string } }[]>(res, `remote links of ${key}`);
  return links.map((l) => l.object?.url ?? '').filter(Boolean);
}

/** Issue keys matching a JQL query, following the new paginated search endpoint. */
export async function searchKeys(jql: string): Promise<string[]> {
  const out: string[] = [];
  let nextPageToken: string | undefined;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql, fields: ['key'], maxResults: 100, nextPageToken }),
    });
    const page = await json<{ issues: { key: string }[]; nextPageToken?: string }>(res, 'search');
    out.push(...page.issues.map((i) => i.key));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return out;
}

/** Posts an ADF comment and returns a link straight to it. */
export async function addComment(key: string, body: unknown): Promise<string> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body }),
  });
  const c = await json<{ id: string }>(res, `comment on ${key}`);
  return `${await siteUrl()}/browse/${key}?focusedCommentId=${c.id}`;
}

export async function siteUrl(): Promise<string> {
  const cached = await kvs.get<string>(keys.baseUrl);
  if (cached) return cached;
  const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`);
  const info = await json<{ baseUrl: string }>(res, 'server info');
  await kvs.set(keys.baseUrl, info.baseUrl);
  return info.baseUrl;
}

/** Names of the components that exist in a project. */
export async function projectComponents(projectKey: string): Promise<string[]> {
  const res = await api.asApp().requestJira(route`/rest/api/3/project/${projectKey}/components`);
  return (await json<{ name: string }[]>(res, `components of ${projectKey}`)).map((c) => c.name);
}

/** The id of the first issue type in `preferred` that the project offers, else its first type. */
export async function issueTypeId(projectKey: string, preferred: string[]): Promise<string> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const meta = await json<{ issueTypes?: { id: string; name: string }[]; values?: { id: string; name: string }[] }>(
    res,
    `issue types of ${projectKey}`,
  );
  const types = meta.issueTypes ?? meta.values ?? [];
  for (const name of preferred) {
    const t = types.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (t) return t.id;
  }
  if (!types[0]) throw new UpstreamError(`Project ${projectKey} has no issue types the app can create`, 400);
  return types[0].id;
}

export async function createIssue(fields: Record<string, unknown>): Promise<string> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ fields }),
  });
  return (await json<{ key: string }>(res, 'create issue')).key;
}

/** Links two issues with the "Relates" link type. Best effort: a missing link type is logged, not thrown. */
export async function linkIssues(inwardKey: string, outwardKey: string): Promise<void> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } }),
  });
  if (!res.ok) console.warn(`Could not link ${inwardKey} and ${outwardKey}: ${res.status}`);
}
