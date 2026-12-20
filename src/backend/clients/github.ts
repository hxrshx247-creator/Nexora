import { fetch } from '@forge/api';
import type { DeploymentRef, PullRequestRef } from '../../shared/types';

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
    const pr = (await res.json()) as {
      state: 'open' | 'closed';
      merged?: boolean;
      merged_at?: string | null;
      merge_commit_sha?: string | null;
    };
    if (pr.merged || pr.merged_at) {
      return { ...ref, state: 'MERGED', mergedAt: pr.merged_at ?? undefined, mergeCommitSha: pr.merge_commit_sha ?? undefined };
    }
    return { ...ref, state: pr.state === 'open' ? 'OPEN' : 'DECLINED', mergedAt: undefined };
  } catch (e) {
    console.warn(`GitHub PR ${ref.repo}#${ref.number}: ${String(e)}`);
    return { ...ref, state: 'UNKNOWN', mergedAt: undefined };
  }
}

function headers(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN;
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'nexora-forge-app',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function gh<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`https://api.github.com${path}`, { headers: headers() });
    if (!res.ok) {
      console.warn(`GitHub ${path}: HTTP ${res.status}`);
      return null;
    }
    return (await res.json()) as T;
  } catch (e) {
    console.warn(`GitHub ${path}: ${String(e)}`);
    return null;
  }
}

/**
 * Add-on 2: finds a successful deployment to `environment` that contains `sha`, i.e. the
 * deployed commit is the merge commit or a descendant of it. Checks the 10 newest deployments,
 * newest first, and returns the oldest of them that contains the fix (when it first shipped).
 * The token needs read access to Deployments and Contents. Never throws.
 */
export async function findDeployment(repo: string, sha: string, environment: string): Promise<DeploymentRef | undefined> {
  const deployments = await gh<{ id: number; sha: string; environment: string }[]>(
    `/repos/${repo}/deployments?environment=${encodeURIComponent(environment)}&per_page=10`,
  );
  let found: DeploymentRef | undefined;
  for (const d of deployments ?? []) {
    const statuses = await gh<{ state: string; created_at: string; environment_url?: string; log_url?: string }[]>(
      `/repos/${repo}/deployments/${d.id}/statuses?per_page=5`,
    );
    const ok = statuses?.find((st) => st.state === 'success');
    if (!ok) continue;
    if (!(await contains(repo, d.sha, sha))) break; // older deployments can't contain it either
    found = {
      provider: 'github',
      repo,
      environment,
      sha: d.sha,
      deployedAt: ok.created_at,
      url: ok.environment_url || ok.log_url || `https://github.com/${repo}/deployments/${encodeURIComponent(environment)}`,
    };
  }
  return found;
}

/** True when `deployedSha` is `fixSha` or a descendant of it. */
async function contains(repo: string, deployedSha: string, fixSha: string): Promise<boolean> {
  if (deployedSha === fixSha) return true;
  const cmp = await gh<{ status: 'ahead' | 'behind' | 'identical' | 'diverged' }>(
    `/repos/${repo}/compare/${fixSha}...${deployedSha}`,
  );
  return cmp?.status === 'ahead' || cmp?.status === 'identical';
}
