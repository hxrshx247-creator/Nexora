// The evidence ladder. Pure: the first rule that applies sets the stage, and each
// check writes an Evidence row with a human sentence the UI shows as written.
import type { ActionItem, Evidence, LadderStage, PullRequestRef } from '../../shared/types';
import { formatDay } from '../lib/text';

export const VERIFIED_LABEL = 'verified';

export type LadderInput = Pick<
  ActionItem,
  'key' | 'dueDate' | 'jiraStatus' | 'isDone' | 'labels' | 'prs' | 'fixVersion' | 'url'
> &
  Partial<Pick<ActionItem, 'deployment' | 'recurredIn'>>;

export function computeLadder(a: LadderInput, now: string): { stage: LadderStage; evidence: Evidence[] } {
  const checkedAt = now;
  const evidence: Evidence[] = [];
  const today = now.slice(0, 10);
  const overdue = !a.isDone && !!a.dueDate && a.dueDate.slice(0, 10) < today;

  evidence.push({
    kind: 'jira_status',
    ok: a.isDone,
    detail: a.isDone
      ? `Marked ${a.jiraStatus} in Jira`
      : overdue
        ? `${a.jiraStatus} in Jira and overdue since ${formatDay(a.dueDate!)}`
        : `${a.jiraStatus} in Jira${a.dueDate ? `, due ${formatDay(a.dueDate)}` : ''}`,
    url: a.url,
    checkedAt,
  });
  if (overdue) return { stage: 'OVERDUE', evidence };
  if (!a.isDone) return { stage: 'OPEN', evidence };

  const merged = a.prs.filter((p) => p.state === 'MERGED');
  evidence.push(prEvidence(a.prs, merged, checkedAt));
  if (merged.length === 0) return { stage: 'CLOSED_NO_EVIDENCE', evidence };

  // Released = a released Jira fix version, or (add-on 2) a successful deployment that contains the merge.
  const fv = a.fixVersion;
  const dep = a.deployment;
  if (dep) {
    evidence.push({
      kind: 'deployment',
      ok: true,
      detail: `Deployed to ${dep.environment} on ${formatDay(dep.deployedAt)}`,
      url: dep.url,
      checkedAt,
    });
  }
  if (fv || !dep) {
    evidence.push({
      kind: 'release',
      ok: !!fv?.released,
      detail: !fv
        ? 'No fix version or deployment found, so there is no sign it was released'
        : fv.released
          ? `Shipped in release ${fv.name}`
          : `Fix version ${fv.name} is not released yet`,
      checkedAt,
    });
  }
  if (!fv?.released && !dep) return { stage: 'MERGED', evidence };

  const verified = a.labels.map((l) => l.toLowerCase()).includes(VERIFIED_LABEL);
  evidence.push({
    kind: 'verification_label',
    ok: verified,
    detail: verified ? 'Verified in production (label "verified")' : 'Released, but nobody has verified the fix yet',
    checkedAt,
  });
  // Add-on 1: a verified fix whose failure came back is still VERIFIED, but flagged.
  if (verified && a.recurredIn?.length) {
    evidence.push({
      kind: 'effectiveness',
      ok: false,
      detail: `Verified, but ${a.recurredIn.join(', ')} looks like the same failure coming back, so the fix may not work`,
      checkedAt,
    });
  }
  return { stage: verified ? 'VERIFIED' : 'RELEASED', evidence };
}

/** Add-on 1: a verified fix whose failure came back. */
export function isIneffective(a: Pick<ActionItem, 'stage' | 'recurredIn'>): boolean {
  return a.stage === 'VERIFIED' && !!a.recurredIn?.length;
}

function prEvidence(all: PullRequestRef[], merged: PullRequestRef[], checkedAt: string): Evidence {
  if (all.length === 0) return { kind: 'pr', ok: false, detail: 'No PR linked to this issue', checkedAt };
  if (merged.length > 0) {
    const p = merged[0];
    return {
      kind: 'pr',
      ok: true,
      detail: `PR #${p.number} merged${p.mergedAt ? ` on ${formatDay(p.mergedAt)}` : ''}`,
      url: p.url,
      checkedAt,
    };
  }
  const p = all[0];
  const state = p.state === 'OPEN' ? 'is still open' : p.state === 'DECLINED' ? 'was closed without merging' : 'could not be checked';
  return { kind: 'pr', ok: false, detail: `PR #${p.number} ${state}, so nothing has merged`, url: p.url, checkedAt };
}

export function isUnresolved(stage: LadderStage): boolean {
  return stage !== 'VERIFIED';
}

/** One short phrase per stage, used in the recurrence comment. */
export function stagePhrase(a: Pick<ActionItem, 'stage' | 'dueDate'>): string {
  switch (a.stage) {
    case 'CLOSED_NO_EVIDENCE':
      return 'Done in Jira, but no merged PR';
    case 'OVERDUE':
      return `Overdue since ${a.dueDate ? formatDay(a.dueDate) : 'its due date'}`;
    case 'OPEN':
      return 'Still open';
    case 'MERGED':
      return 'Merged, but not released';
    case 'RELEASED':
      return 'Released, but not verified';
    case 'VERIFIED':
      return 'Verified';
  }
}
