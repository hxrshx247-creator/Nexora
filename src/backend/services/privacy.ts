// Marketplace readiness: Atlassian's user privacy rules for apps that store personal data.
// Nexora keeps Atlassian account ids (fix owners, escalation contacts) and display names, so once
// a week it reports them, and scrubs any account that has been closed.
import { privacy } from '@forge/api';
import { kvs } from '@forge/kvs';
import type { ActionItem, AppConfig } from '../../shared/types';
import * as store from '../storage';

export interface PrivacyResult {
  reported: number;
  closed: number;
  scrubbed: number; // stored records changed
}

/** Every account id Nexora stores, with the last time we stored data about it. */
export function storedAccounts(actions: ActionItem[], config?: AppConfig): { accountId: string; updatedAt: string }[] {
  const latest = new Map<string, string>();
  const see = (id: string | undefined, at: string) => {
    if (!id) return;
    const prev = latest.get(id);
    if (!prev || prev < at) latest.set(id, at);
  };
  for (const a of actions) see(a.ownerAccountId, a.lastCheckedAt);
  const since = '2020-01-01T00:00:00.000Z'; // config contacts: report any change
  for (const id of config?.escalationAccountIds ?? []) see(id, since);
  for (const ids of Object.values(config?.escalationByService ?? {})) for (const id of ids) see(id, since);
  return [...latest].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
}

export function scrubAction(a: ActionItem, closed: Set<string>): ActionItem | null {
  if (!a.ownerAccountId || !closed.has(a.ownerAccountId)) return null;
  const { ownerAccountId: _id, ownerName: _name, ...rest } = a;
  return rest;
}

export function scrubConfig(c: AppConfig, closed: Set<string>): AppConfig | null {
  const keep = (ids: string[]) => ids.filter((id) => !closed.has(id));
  const list = c.escalationAccountIds ?? [];
  const byService = Object.fromEntries(
    Object.entries(c.escalationByService ?? {}).map(([s, ids]) => [s, keep(ids)] as const).filter(([, ids]) => ids.length),
  );
  const changed =
    keep(list).length !== list.length ||
    JSON.stringify(byService) !== JSON.stringify(c.escalationByService ?? {});
  return changed ? { ...c, escalationAccountIds: keep(list), escalationByService: byService } : null;
}

export async function reportAndScrub(): Promise<PrivacyResult> {
  const actions = await store.listActionsStored();
  const saved = await kvs.get<AppConfig>(store.keys.config); // only a saved config can be rewritten
  const accounts = storedAccounts(actions, saved ?? undefined);
  if (!accounts.length) return { reported: 0, closed: 0, scrubbed: 0 };
  const updates = (await privacy.reportPersonalData(accounts)) ?? [];
  const closed = new Set(updates.filter((u) => u.status === 'closed').map((u) => u.accountId));
  let scrubbed = 0;
  if (closed.size) {
    for (const a of actions) {
      const clean = scrubAction(a, closed);
      if (clean) {
        await store.putAction(clean);
        scrubbed++;
      }
    }
    const clean = saved && scrubConfig(saved, closed);
    if (clean) {
      await store.setConfig(clean);
      scrubbed++;
    }
  }
  // Display names refresh from Jira on the daily check, so 'updated' accounts need nothing here.
  return { reported: accounts.length, closed: closed.size, scrubbed };
}
