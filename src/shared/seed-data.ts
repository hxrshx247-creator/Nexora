// Demo data for ShopLine, a fictional shop with three services.
// Used by scripts/seed.ts (to fill a Jira + Confluence site), by the tests and by the UI mocks.
// Keys here are the keys the contract uses. On a fresh site the seed script maps them to
// the real keys Jira hands out and prints that mapping.
import type { LadderStage, Severity } from './types';

export interface SeedIncident {
  key: string;
  summary: string;
  description: string;
  services: string[];
  symptoms: string[];
  severity: Severity;
  rootCause: string;
  postmortemTitle: string;
  actionKeys: string[];
}

export interface SeedAction {
  key: string;
  incidentKey: string;
  title: string;
  expectedStage: LadderStage;
  done: boolean;
  dueInDays?: number; // due date relative to the seed day; negative = already overdue
  pr?: 'merged' | 'open'; // a PR the seed script opens in the demo repo
  fixVersion?: 'released' | 'unreleased';
  verified?: boolean;
}

export const SEED_SERVICES = ['auth-service', 'notifications-worker', 'payments-api'];
export const RELEASED_VERSION = '2026.11';
export const UNRELEASED_VERSION = '2027.01';

export const SEED_INCIDENTS: SeedIncident[] = [
  {
    key: 'INC-1',
    summary: 'Login failures after cert rotation',
    description:
      'Users could not sign in to the web and mobile apps for 40 minutes. The identity provider handshake failed right after the scheduled certificate rotation.',
    services: ['auth-service'],
    symptoms: ['login', 'tls'],
    severity: 'SEV1',
    rootCause: 'The rotated certificate bundle was missing the intermediate certificate.',
    postmortemTitle: 'Postmortem: INC-1 login failures after cert rotation',
    actionKeys: ['ENG-31', 'ENG-32'],
  },
  {
    key: 'INC-2',
    summary: 'Push notifications delayed 2 h',
    description:
      'Order shipped and promo pushes arrived about two hours late during the Friday sale. The worker backlog kept growing while CPU stayed low.',
    services: ['notifications-worker'],
    symptoms: ['queue-backlog', 'latency'],
    severity: 'SEV2',
    rootCause: 'Consumer autoscaling was capped at 2 replicas, far below sale traffic.',
    postmortemTitle: 'Postmortem: INC-2 push notifications delayed',
    actionKeys: ['ENG-35', 'ENG-36'],
  },
  {
    key: 'INC-3',
    summary: 'Checkout timeouts — DB pool exhausted',
    description:
      'Checkout requests timed out for 25 minutes at evening peak. Payment calls waited on database connections until the gateway gave up.',
    services: ['payments-api'],
    symptoms: ['timeout', 'db-pool'],
    severity: 'SEV1',
    rootCause: 'The database connection pool was exhausted under peak load because its limit was still 20.',
    postmortemTitle: 'Postmortem: INC-3 checkout timeouts',
    actionKeys: ['ENG-41', 'ENG-42'],
  },
  {
    key: 'INC-4',
    summary: 'Duplicate charge on retry',
    description:
      'Some customers were billed twice when the mobile app resent a purchase after a slow network response.',
    services: ['payments-api'],
    symptoms: ['idempotency', 'retry'],
    severity: 'SEV2',
    rootCause: 'Resent purchase calls carried no idempotency key, so each one created a new charge.',
    postmortemTitle: 'Postmortem: INC-4 duplicate charge on retry',
    actionKeys: ['ENG-44'],
  },
  {
    key: 'INC-5',
    summary: 'Password reset emails not sent',
    description: 'Reset links never reached inboxes for half a day. The mail relay rejected every message.',
    services: ['notifications-worker'],
    symptoms: ['email', 'smtp'],
    severity: 'SEV3',
    rootCause: 'The SMTP relay credentials expired and nobody owned their renewal.',
    postmortemTitle: 'Postmortem: INC-5 password reset emails not sent',
    actionKeys: ['ENG-47', 'ENG-48'],
  },
  {
    key: 'INC-6',
    summary: 'Session drops on deploy',
    description: 'Everyone signed in was logged out whenever a new build rolled out, so carts were lost mid-purchase.',
    services: ['auth-service'],
    symptoms: ['session', 'deploy'],
    severity: 'SEV3',
    rootCause: 'Sessions were kept in process memory and vanished when pods restarted.',
    postmortemTitle: 'Postmortem: INC-6 session drops on deploy',
    actionKeys: ['ENG-51', 'ENG-52'],
  },
];

export const SEED_ACTIONS: SeedAction[] = [
  { key: 'ENG-31', incidentKey: 'INC-1', title: 'Validate full chain before cert rotation', expectedStage: 'VERIFIED', done: true, pr: 'merged', fixVersion: 'released', verified: true },
  { key: 'ENG-32', incidentKey: 'INC-1', title: 'Alert 14 days before certificate expiry', expectedStage: 'RELEASED', done: true, pr: 'merged', fixVersion: 'released' },
  { key: 'ENG-35', incidentKey: 'INC-2', title: 'Raise worker autoscaling cap to 12', expectedStage: 'MERGED', done: true, pr: 'merged', fixVersion: 'unreleased' },
  { key: 'ENG-36', incidentKey: 'INC-2', title: 'Alert on queue age over 5 minutes', expectedStage: 'OPEN', done: false, dueInDays: 25 },
  { key: 'ENG-41', incidentKey: 'INC-3', title: 'Raise pool limit and add saturation alert', expectedStage: 'CLOSED_NO_EVIDENCE', done: true },
  { key: 'ENG-42', incidentKey: 'INC-3', title: 'Add load test for checkout', expectedStage: 'OVERDUE', done: false, dueInDays: -19 },
  { key: 'ENG-44', incidentKey: 'INC-4', title: 'Require idempotency key on purchase calls', expectedStage: 'VERIFIED', done: true, pr: 'merged', fixVersion: 'released', verified: true },
  { key: 'ENG-47', incidentKey: 'INC-5', title: 'Move SMTP credentials to the secrets manager', expectedStage: 'CLOSED_NO_EVIDENCE', done: true, pr: 'open' },
  { key: 'ENG-48', incidentKey: 'INC-5', title: 'Name an owner for mail relay renewal', expectedStage: 'VERIFIED', done: true, pr: 'merged', fixVersion: 'released', verified: true },
  { key: 'ENG-51', incidentKey: 'INC-6', title: 'Store sessions in Redis', expectedStage: 'OPEN', done: false, dueInDays: 39 },
  { key: 'ENG-52', incidentKey: 'INC-6', title: 'Drain connections before pod shutdown', expectedStage: 'OVERDUE', done: false, dueInDays: -11 },
];

/** ISO date that is `days` away from `from`. */
export function dueDateFrom(from: Date, days: number): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** The incident created live in the demo video. */
export const DEMO_INCIDENT = {
  key: 'INC-7',
  summary: 'Checkout requests timing out at peak',
  description: 'Checkout requests are timing out at peak and payment calls are slow. Database connections look saturated.',
  services: ['payments-api'],
  symptoms: ['timeout', 'db-pool'],
  severity: 'SEV1' as Severity,
};
