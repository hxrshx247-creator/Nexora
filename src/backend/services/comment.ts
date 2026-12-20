// Builds the Jira comments Nexora posts, in Atlassian Document Format. Pure.
import type { ActionItem, Incident, RecurrenceMatch } from '../../shared/types';
import { stagePhrase } from './ladder';

type Node = Record<string, unknown>;
const text = (t: string, marks?: Node[]): Node => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });
const strong = (t: string) => text(t, [{ type: 'strong' }]);
const link = (t: string, href: string) => text(t, [{ type: 'link', attrs: { href } }]);
const mention = (id: string, name?: string): Node => ({ type: 'mention', attrs: { id, text: `@${name ?? 'owner'}` } });
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });

export function recurrenceCommentAdf(m: RecurrenceMatch, past: Incident | undefined, actions: ActionItem[]): Node {
  const unresolved = actions.filter((a) => m.unresolvedActionKeys.includes(a.key));
  const why = m.reasons.map((r) => r.detail.charAt(0).toLowerCase() + r.detail.slice(1)).join(' · ');
  const items: Node[] = unresolved.map((a) => {
    const content: Node[] = [link(a.key, a.url), text(` ${a.title} — ${stagePhrase(a)}`)];
    if (a.ownerAccountId) content.push(text(' ('), mention(a.ownerAccountId, a.ownerName), text(')'));
    return { type: 'listItem', content: [para(...content)] };
  });
  const body: Node[] = [
    para(
      strong('Possible recurrence of '),
      past ? link(m.pastIncidentKey, past.url) : strong(m.pastIncidentKey),
      strong(` "${m.pastSummary}"`),
      text(` (match ${m.score.toFixed(2)})`),
    ),
    para(strong('Why: '), text(why)),
  ];
  const ineffective = actions.filter((a) => m.ineffectiveFixKeys?.includes(a.key));
  if (items.length) {
    body.push(para(text('Fixes from that incident that are not verified:')));
    body.push({ type: 'bulletList', content: items });
  }
  if (ineffective.length) {
    body.push(para(text('These fixes were verified, yet the failure looks like it came back, so they may not have worked:')));
    body.push({
      type: 'bulletList',
      content: ineffective.map((a) => {
        const c: Node[] = [link(a.key, a.url), text(` ${a.title}`)];
        if (a.ownerAccountId) c.push(text(' ('), mention(a.ownerAccountId, a.ownerName), text(')'));
        return { type: 'listItem', content: [para(...c)] };
      }),
    });
  }
  if (!items.length && !ineffective.length) {
    body.push(para(text('That incident has no tracked fixes, so this may be a new cause.')));
  }
  body.push(para(text('— Nexora', [{ type: 'em' }])));
  return { type: 'doc', version: 1, content: body };
}

/** Plain-text twin of the recurrence comment, for tests, logs and Rovo answers. */
export function recurrenceCommentText(m: RecurrenceMatch, actions: ActionItem[]): string {
  const lines = [
    `Possible recurrence of ${m.pastIncidentKey} "${m.pastSummary}" (match ${m.score.toFixed(2)})`,
    `Why: ${m.reasons.map((r) => r.detail).join(' · ')}`,
  ];
  const unresolved = actions.filter((a) => m.unresolvedActionKeys.includes(a.key));
  if (unresolved.length) {
    lines.push('Fixes from that incident that are not verified:');
    for (const a of unresolved) lines.push(`${a.key} ${a.title} — ${stagePhrase(a)}${a.ownerName ? ` (@${a.ownerName})` : ''}`);
  }
  const ineffective = actions.filter((a) => m.ineffectiveFixKeys?.includes(a.key));
  if (ineffective.length) {
    lines.push('These fixes were verified, yet the failure looks like it came back, so they may not have worked:');
    for (const a of ineffective) lines.push(`${a.key} ${a.title}${a.ownerName ? ` (@${a.ownerName})` : ''}`);
  }
  return lines.join('\n');
}

export function nudgeCommentAdf(a: ActionItem): Node {
  const why =
    a.stage === 'OVERDUE'
      ? `This postmortem action from ${a.incidentKey} is ${stagePhrase(a).toLowerCase()}.`
      : `This postmortem action from ${a.incidentKey} is marked Done, but no merged PR is linked, so there is no evidence the fix shipped. Link the PR, or reopen this issue if the fix never landed.`;
  const content: Node[] = [];
  if (a.ownerAccountId) content.push(mention(a.ownerAccountId, a.ownerName), text(' '));
  content.push(text(why));
  return { type: 'doc', version: 1, content: [para(...content), para(text('— Nexora daily check', [{ type: 'em' }]))] };
}
