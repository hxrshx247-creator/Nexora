import api, { route } from '@forge/api';
import { UpstreamError } from '../errors';

export interface ConfluencePage {
  id: string;
  title: string;
  spaceKey: string;
  labels: string[];
  storage: string;
  url: string;
}

async function json<T>(res: { ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }, what: string): Promise<T> {
  if (!res.ok) throw new UpstreamError(`Confluence ${what} failed with ${res.status}: ${(await res.text()).slice(0, 200)}`, res.status);
  return (await res.json()) as T;
}

export async function getPage(id: string): Promise<ConfluencePage> {
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage&include-labels=true`);
  const p = await json<{
    id: string;
    title: string;
    spaceId: string;
    body: { storage: { value: string } };
    labels?: { results: { name: string }[] };
    _links: { webui: string; base?: string };
  }>(res, `get page ${id}`);
  const spaceRes = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces/${p.spaceId}`);
  const space = await json<{ key: string; _links?: { base?: string } }>(spaceRes, `get space ${p.spaceId}`);
  const base = p._links.base ?? space._links?.base ?? '';
  return {
    id: p.id,
    title: p.title,
    spaceKey: space.key,
    labels: (p.labels?.results ?? []).map((l) => l.name.toLowerCase()),
    storage: p.body.storage.value,
    url: `${base}${p._links.webui}`,
  };
}

/**
 * Ids of the pages with a label in a space. Tries CQL search first; on a new site the search
 * index can lag by minutes, so when search finds nothing it lists the space's pages directly
 * (ingestPostmortem checks each page's label and space itself).
 */
export async function findLabelledPageIds(spaceKey: string, label: string): Promise<string[]> {
  const cql = `type=page and space="${spaceKey}" and label="${label}"`;
  const out: string[] = [];
  let start = 0;
  for (;;) {
    const res = await api.asApp().requestConfluence(route`/wiki/rest/api/content/search?cql=${cql}&limit=50&start=${String(start)}`);
    const page = await json<{ results: { id: string }[]; size: number }>(res, 'page search');
    out.push(...page.results.map((r) => r.id));
    if (page.results.length < 50) break;
    start += 50;
  }
  return out.length ? out : listSpacePageIds(spaceKey);
}

/** Every current page in a space, up to 1000, without the search index. */
export async function listSpacePageIds(spaceKey: string, max = 1000): Promise<string[]> {
  const spacesRes = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
  const spaceId = (await json<{ results: { id: string }[] }>(spacesRes, `find space ${spaceKey}`)).results[0]?.id;
  if (!spaceId) throw new UpstreamError(`Confluence space ${spaceKey} was not found. Check the postmortem space key in Nexora settings.`, 404);
  const out: string[] = [];
  let cursor = '';
  while (out.length < max) {
    const res = await api
      .asApp()
      .requestConfluence(cursor ? route`/wiki/api/v2/spaces/${spaceId}/pages?limit=250&status=current&cursor=${cursor}` : route`/wiki/api/v2/spaces/${spaceId}/pages?limit=250&status=current`);
    const page = await json<{ results: { id: string }[]; _links?: { next?: string } }>(res, 'list pages');
    out.push(...page.results.map((r) => r.id));
    const next = page._links?.next?.match(/[?&]cursor=([^&]+)/)?.[1];
    if (!next) break;
    cursor = decodeURIComponent(next);
  }
  return out;
}

/** Add-on 6: create a page, or update it when one with the same title exists in the space. */
export async function upsertPage(
  spaceKey: string,
  title: string,
  storage: string,
): Promise<{ id: string; url: string; created: boolean }> {
  const spacesRes = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
  const spaces = await json<{ results: { id: string }[] }>(spacesRes, `find space ${spaceKey}`);
  const spaceId = spaces.results[0]?.id;
  if (!spaceId) throw new UpstreamError(`Confluence space ${spaceKey} was not found`, 404);

  const findRes = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces/${spaceId}/pages?title=${title}&limit=1`);
  const existing = (await json<{ results: { id: string; version: { number: number } }[] }>(findRes, 'find page')).results[0];
  const body = { representation: 'storage', value: storage };
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  let page: { id: string; _links: { webui: string; base?: string } };
  if (existing) {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${existing.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ id: existing.id, status: 'current', title, body, version: { number: existing.version.number + 1, message: 'Nexora weekly digest' } }),
    });
    page = await json(res, 'update page');
  } else {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ spaceId, status: 'current', title, body }),
    });
    page = await json(res, 'create page');
  }
  return { id: page.id, url: `${page._links.base ?? ''}${page._links.webui}`, created: !existing };
}
