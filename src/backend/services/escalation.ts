// Add-on 5: escalation rules. Pure. A risky fix (overdue, or closed without evidence) that has
// sat for `escalationDays` after its owner was nudged is escalated once to the service's
// escalation contacts (for example the engineering manager). Jira has no "manager" field, so the
// contacts come from settings: per service, or one list for everything.
import type { ActionItem, AppConfig } from '../../shared/types';
import { stagePhrase } from './ladder';
import { formatDay } from '../lib/text';

const DAY = 86_400_000;

export function escalationContacts(config: AppConfig, services: string[]): string[] {
  for (const s of services) {
    const list = config.escalationByService?.[s];
    if (list?.length) return list;
  }
  return config.escalationAccountIds ?? [];
}

export function isRisky(a: Pick<ActionItem, 'stage'>): boolean {
  return a.stage === 'OVERDUE' || a.stage === 'CLOSED_NO_EVIDENCE';
}

/** Days the fix has been risky since we first told its owner (or since its due date if never nudged). */
export function daysWaiting(a: ActionItem, now: string): number | null {
  const since = a.nudgedAt ?? (a.stage === 'OVERDUE' ? a.dueDate : undefined);
  if (!since) return null;
  return Math.floor((Date.parse(now) - Date.parse(since)) / DAY);
}

export function shouldEscalate(a: ActionItem, config: AppConfig, services: string[], now: string): boolean {
  if (!isRisky(a) || a.escalatedAt) return false;
  const days = daysWaiting(a, now);
  const limit = config.escalationDays ?? 7;
  return days !== null && days >= limit && escalationContacts(config, services).length > 0;
}

type Node = Record<string, unknown>;

export function escalationCommentAdf(a: ActionItem, contacts: string[], days: number): Node {
  const t = (text: string): Node => ({ type: 'text', text });
  const mention = (id: string): Node => ({ type: 'mention', attrs: { id } });
  const who: Node[] = contacts.flatMap((id, i) => (i ? [t(', '), mention(id)] : [mention(id)]));
  const since = a.nudgedAt ? `the owner was reminded on ${formatDay(a.nudgedAt)}` : `it was due on ${formatDay(a.dueDate!)}`;
  const owner: Node[] = a.ownerAccountId ? [t(' Owner: '), mention(a.ownerAccountId), t('.')] : [t(' It has no owner.')];
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Escalation: ', marks: [{ type: 'strong' }] },
          ...who,
          t(` — this postmortem fix from ${a.incidentKey} is still "${stagePhrase(a)}" ${days} days after ${since}.`),
          ...owner,
        ],
      },
      {
        type: 'paragraph',
        content: [t('Until it ships and is verified, the failure behind it can come back. — Nexora daily check')],
      },
    ],
  };
}
