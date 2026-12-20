// Forge KVS access. One key per record, as in the contract's data model.
import { kvs, WhereConditions } from '@forge/kvs';
import type { ActionItem, AppConfig, Incident, Postmortem, RecurrenceMatch } from '../shared/types';
import { DEFAULT_CONFIG } from '../shared/types';

export const keys = {
  config: 'config',
  incident: (k: string) => `incident:${k}`,
  postmortem: (id: string) => `postmortem:${id}`,
  action: (k: string) => `action:${k}`,
  matches: (k: string) => `matches:${k}`,
  incidentIndex: 'index:incidents',
  baseUrl: 'meta:baseUrl',
};

/**
 * The saved config, or else the NEXORA_CONFIG Forge variable (JSON), so a fresh install works
 * before anyone opens the settings page. Either the word default, or JSON with the fields that differ
 * from DEFAULT_CONFIG: forge variables set NEXORA_CONFIG default
 */
export async function getConfig(): Promise<AppConfig | undefined> {
  const saved = await kvs.get<AppConfig>(keys.config);
  if (saved) return saved;
  const raw = process.env.NEXORA_CONFIG;
  if (!raw) return undefined;
  if (raw.trim().toLowerCase() === 'default') return { ...DEFAULT_CONFIG };
  try {
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<AppConfig>) };
  } catch {
    console.error('NEXORA_CONFIG is not valid JSON, ignoring it.');
    return undefined;
  }
}
export const setConfig = (c: AppConfig) => kvs.set(keys.config, c);

export const getIncident = (k: string) => kvs.get<Incident>(keys.incident(k));
export async function putIncident(i: Incident): Promise<void> {
  await kvs.set(keys.incident(i.key), i);
  const index = (await kvs.get<string[]>(keys.incidentIndex)) ?? [];
  if (!index.includes(i.key)) await kvs.set(keys.incidentIndex, [...index, i.key]);
}
/** Makes sure every key is in the incident index. Parallel ingests can race on the index, so sync calls this after them. */
export async function ensureIndexed(incidentKeys: string[]): Promise<void> {
  const index = (await kvs.get<string[]>(keys.incidentIndex)) ?? [];
  const missing = incidentKeys.filter((k) => !index.includes(k));
  if (missing.length) await kvs.set(keys.incidentIndex, [...index, ...missing]);
}
export async function listIncidentsStored(): Promise<Incident[]> {
  const index = (await kvs.get<string[]>(keys.incidentIndex)) ?? [];
  const all = await Promise.all(index.map(getIncident));
  return all.filter((x): x is Incident => !!x);
}

export const getPostmortem = (id: string) => kvs.get<Postmortem>(keys.postmortem(id));
export const putPostmortem = (p: Postmortem) => kvs.set(keys.postmortem(p.pageId), p);

export const getAction = (k: string) => kvs.get<ActionItem>(keys.action(k));
export const putAction = (a: ActionItem) => kvs.set(keys.action(a.key), a);

export const getMatches = async (k: string) => (await kvs.get<RecurrenceMatch[]>(keys.matches(k))) ?? [];
export const putMatches = (k: string, m: RecurrenceMatch[]) => kvs.set(keys.matches(k), m);

/** Every value whose key starts with a prefix. Under 100 records, so a full scan is fine. */
async function scan<T>(prefix: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<T>();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export const listActionsStored = () => scan<ActionItem>('action:');
export const listAllMatches = async () => (await scan<RecurrenceMatch[]>('matches:')).flat();
