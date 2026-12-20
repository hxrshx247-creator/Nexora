import { fetch } from '@forge/api';
import type { PullRequestRef } from '../../shared/types';

/**
 * Reads PR state from GitHub with the read-only token stored as an encrypted Forge
 * variable (forge variables set --encrypt GITHUB_TOKEN ...). Never throws: a PR we
 * cannot read stays UNKNOWN, which the ladder treats as "not merged".
 */
export async function checkPr(ref: PullRequestRef): Promise<PullRequestRef> {
  if (ref.provider !== 'github') return { ...ref, state: 'UNKNOWN' };
  const token = process.env.GITHUB_TOKEN;
  try {
    const res = await fetch(`https://api.github.com/repos/${ref.repo}/pulls/${ref.number}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'nexora-forge-app',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) {
      console.warn(`GitHub PR ${ref.repo}#${ref.number}: HTTP ${res.status}`);
      return { ...ref, state: 'UNKNOWN', mergedAt: undefined };
    }
    const pr = (await res.json()) as { state: 'open' | 'closed'; merged?: boolean; merged_at?: string | null };
    if (pr.merged || pr.merged_at) return { ...ref, state: 'MERGED', mergedAt: pr.merged_at ?? undefined };
    return { ...ref, state: pr.state === 'open' ? 'OPEN' : 'DECLINED', mergedAt: undefined };
  } catch (e) {
    console.warn(`GitHub PR ${ref.repo}#${ref.number}: ${String(e)}`);
    return { ...ref, state: 'UNKNOWN', mergedAt: undefined };
  }
}
