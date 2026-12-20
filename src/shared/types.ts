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
  // ---- Add-on settings (all optional; defaults in DEFAULT_CONFIG) ----
  semanticMatching?: boolean; // stemming, synonyms and rare-word weighting in the text factor
  deploymentEnvironment?: string; // GitHub deployment environment that counts as Released, e.g. 'production'
  escalationDays?: number; // days a risky fix may sit after its nudge before escalation
  escalationAccountIds?: string[]; // Atlassian account ids to escalate to (e.g. engineering managers)
  escalationByService?: Record<string, string[]>; // per-service escalation contacts, override the list above
  digestEnabled?: boolean; // weekly reliability digest page in the postmortem space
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
  parsedWith?: 'template' | 'freeform';
}

export interface PullRequestRef {
  provider: 'bitbucket' | 'github';
  repo: string;
  number: number;
  state: 'OPEN' | 'MERGED' | 'DECLINED' | 'UNKNOWN';
  mergedAt?: string; // ISO date, set when state is MERGED
  mergeCommitSha?: string; // GitHub only, used to find deployments
  url: string;
}

export interface DeploymentRef {
  provider: 'github';
  repo: string;
  environment: string;
  sha: string;
  deployedAt: string; // ISO date of the successful deployment status
  url?: string;
}

export interface Evidence {
  kind: 'jira_status' | 'pr' | 'release' | 'verification_label' | 'deployment' | 'effectiveness';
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
  nudgedAt?: string; // when that nudge was posted
  escalatedAt?: string; // set once the escalation comment is posted
  resolvedAt?: string; // Jira resolution date, for on-time completion
  deployment?: DeploymentRef; // a successful deployment that contains the merged fix
  recurredIn?: string[]; // later incidents that matched this fix's incident after it was VERIFIED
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
  ineffectiveFixKeys?: string[]; // past actions that were VERIFIED, yet the failure came back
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
  ineffectiveFixCount?: number; // verified fixes whose failure came back
}

// ---- Add-on shapes ----

export interface MonthTrend {
  month: string; // 'YYYY-MM'
  incidents: number;
  recurrences: number; // incidents that month with a live match
}

export interface ServiceScorecard {
  service: string;
  incidents: number;
  recurrences: number;
  fixes: number;
  completionRate: number; // done / all
  onTimeRate: number | null; // done by due date / done with a due date; null when none had one
  verificationRate: number; // VERIFIED / done
  atRisk: number; // CLOSED_NO_EVIDENCE + OVERDUE
  ineffectiveFixes: number;
}

export interface Trends {
  months: MonthTrend[]; // oldest first
  services: ServiceScorecard[]; // most incidents first
  recurrenceRate: number; // incidents with a live match / all incidents
}

export interface DraftActionItem {
  title: string;
  why: string; // the root-cause words or rule it came from
  suggestedOwnerAccountId?: string;
  suggestedOwnerName?: string;
  dueInDays: number;
}

export interface DigestResult {
  pageId: string;
  url: string;
  title: string;
  created: boolean; // false when this week's page was updated
}

export type IncidentSource = 'pagerduty' | 'opsgenie' | 'incidentio' | 'generic';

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

export type MatchWithActions = RecurrenceMatch & { pastActions: ActionItem[]; pastOccurredAt?: string };

/** A row of listIncidents: the incident plus the past incidents it live-matches. */
export type IncidentRow = Incident & { matchCount: number; matchedKeys: string[] };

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
  semanticMatching: false, // opt-in: it widens the text factor, so pair it with a 0.55 threshold
  deploymentEnvironment: 'production',
  escalationDays: 7,
  escalationAccountIds: [],
  escalationByService: {},
  digestEnabled: true,
};
