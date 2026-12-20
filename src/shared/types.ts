// src/shared/types.ts — the single source of truth for shapes.
// Change a shape in the contract doc first, then here.
// Added during the build: ActionItem.labels, ActionItem.nudgedStage and PullRequestRef.mergedAt.

export type Severity = 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4';

export type LadderStage =
  | 'OPEN' // not Done in Jira
  | 'OVERDUE' // not Done and past due date
  | 'CLOSED_NO_EVIDENCE' // Done, but no merged PR linked (the red flag)
  | 'MERGED' // linked PR merged
  | 'RELEASED' // merged + fixVersion released in Jira
  | 'VERIFIED'; // released + label 'verified' on the action item

export const LADDER_STAGES: LadderStage[] = [
  'OPEN',
  'OVERDUE',
  'CLOSED_NO_EVIDENCE',
  'MERGED',
  'RELEASED',
  'VERIFIED',
];

/** Risk order used by listActionItems: most worrying first. */
export const RISK_ORDER: LadderStage[] = [
  'CLOSED_NO_EVIDENCE',
  'OVERDUE',
  'OPEN',
  'MERGED',
  'RELEASED',
  'VERIFIED',
];

export interface AppConfig {
  incidentProjectKey: string; // e.g. 'INC'
  actionProjectKey: string; // e.g. 'ENG'
  postmortemSpaceKey: string; // e.g. 'SRE'
  postmortemLabel: string; // default 'postmortem'
  actionLabel: string; // default 'postmortem-action'
  matchThreshold: number; // default 0.5, range 0..1
  prProvider: 'bitbucket' | 'github';
  prRepo: string; // 'workspace/repo' or 'owner/repo'
}

export interface Incident {
  key: string; // Jira issue key, e.g. 'INC-12'
  summary: string;
  description: string; // plain text, ADF flattened
  services: string[]; // Jira components
  symptoms: string[]; // Jira labels, lowercased
  severity: Severity;
  occurredAt: string; // ISO date (issue created)
  rootCause?: string; // filled from the postmortem
  postmortemPageId?: string;
  actionItemKeys: string[];
  url: string;
}

export interface Postmortem {
  pageId: string;
  title: string;
  incidentKey: string;
  rootCause: string;
  actionItemKeys: string[]; // Jira keys found on the page
  url: string;
  parsedAt: string;
}

export interface PullRequestRef {
  provider: 'bitbucket' | 'github';
  repo: string;
  number: number;
  state: 'OPEN' | 'MERGED' | 'DECLINED' | 'UNKNOWN';
  mergedAt?: string; // ISO date, set when state is MERGED
  url: string;
}

export interface Evidence {
  kind: 'jira_status' | 'pr' | 'release' | 'verification_label';
  ok: boolean;
  detail: string; // human sentence shown in the UI
  url?: string;
  checkedAt: string;
}

export interface ActionItem {
  key: string; // e.g. 'ENG-41'
  incidentKey: string;
  title: string;
  ownerAccountId?: string;
  ownerName?: string;
  dueDate?: string; // ISO date
  jiraStatus: string;
  isDone: boolean; // statusCategory === 'done'
  labels: string[]; // Jira labels, lowercased
  prs: PullRequestRef[];
  fixVersion?: { name: string; released: boolean };
  stage: LadderStage;
  evidence: Evidence[];
  url: string;
  lastCheckedAt: string;
  nudgedStage?: LadderStage; // set by dailyCheck so a nudge comment is never repeated
}

export interface MatchReason {
  factor: 'service' | 'symptom' | 'text';
  weight: number; // contribution to the score
  detail: string; // e.g. 'Same service: payments-api'
}

export interface RecurrenceMatch {
  newIncidentKey: string;
  pastIncidentKey: string;
  pastSummary: string;
  score: number; // 0..1, rounded to 2 dp
  reasons: MatchReason[];
  unresolvedActionKeys: string[]; // past actions not VERIFIED
  feedback: 'confirmed' | 'dismissed' | null;
  alertedAt?: string; // set once the Jira comment is posted
  createdAt: string;
}

export interface DashboardStats {
  incidentCount: number;
  recurrenceCount: number; // matches not dismissed
  actionsByStage: Record<LadderStage, number>;
  completionRate: number; // done / all
  verificationRate: number; // VERIFIED / done
  topRecurringServices: { service: string; count: number }[];
}

// ---- Resolver envelope ----

export type ErrorCode =
  | 'NOT_FOUND'
  | 'NOT_CONFIGURED'
  | 'INVALID_INPUT'
  | 'UPSTREAM_ERROR' // Jira, Confluence or PR API failed
  | 'FORBIDDEN';

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };

export type MatchWithActions = RecurrenceMatch & { pastActions: ActionItem[] };

export interface IncidentView {
  incident: Incident;
  postmortem?: Postmortem;
  matches: MatchWithActions[];
}

export const DEFAULT_CONFIG: AppConfig = {
  incidentProjectKey: 'INC',
  actionProjectKey: 'ENG',
  postmortemSpaceKey: 'SRE',
  postmortemLabel: 'postmortem',
  actionLabel: 'postmortem-action',
  matchThreshold: 0.5,
  prProvider: 'github',
  prRepo: '',
};
