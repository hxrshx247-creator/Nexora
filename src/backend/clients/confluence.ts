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

/** Ids of every page with a label in a space. */
export async function findLabelledPageIds(spaceKey: string, label: string): Promise<string[]> {
  const cql = `type=page and space="${spaceKey}" and label="${label}"`;
  const out: string[] = [];
  let start = 0;
  for (;;) {
    const res = await api.asApp().requestConfluence(route`/wiki/rest/api/content/search?cql=${cql}&limit=50&start=${String(start)}`);
    const page = await json<{ results: { id: string }[]; size: number }>(res, 'page search');
    out.push(...page.results.map((r) => r.id));
    if (page.results.length < 50) return out;
    start += 50;
  }
}
