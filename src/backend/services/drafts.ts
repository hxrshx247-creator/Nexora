// Add-on 9: draft postmortem action items from an incident's root cause, for an engineer to
// approve. Rule-based and explainable: each draft says which words it came from. Pure.
import type { ActionItem, DraftActionItem, Incident, Severity } from '../../shared/types';
import { concepts } from '../lib/semantic';

interface Rule {
  when: RegExp;
  label: string;
  drafts: (svc: string) => string[];
}

const RULES: Rule[] = [
  { when: /pool|connection|saturat|exhaust/i, label: 'connection pool exhaustion', drafts: (s) => [`Alert on ${s} connection pool saturation above 80%`, `Load test ${s} at 2x peak traffic`] },
  { when: /cert|tls|ssl|handshake/i, label: 'certificate problem', drafts: (s) => [`Alert 14 days before any ${s} certificate expires`, `Validate the full certificate chain before rotation in ${s}`] },
  { when: /expir|rotat|credential|password|secret|token/i, label: 'expired credential', drafts: (s) => [`Move ${s} credentials to the secrets manager with automatic rotation`, `Name an owner for renewing ${s} credentials`] },
  { when: /autoscal|replica|capacity|capped|limit|quota/i, label: 'capacity limit', drafts: (s) => [`Review autoscaling limits for ${s} against last year's peak`, `Alert when ${s} runs at its scaling cap`] },
  { when: /queue|backlog|consumer|lag/i, label: 'queue backlog', drafts: (s) => [`Alert on ${s} queue age over 5 minutes`] },
  { when: /retry|idempot|duplicate|twice/i, label: 'retries and duplicates', drafts: (s) => [`Require idempotency keys on ${s} write calls`, `Add a test that replays a retried request against ${s}`] },
  { when: /deploy|rollout|restart|release/i, label: 'deploy-related failure', drafts: (s) => [`Add a canary stage to ${s} deploys with automatic rollback`, `Drain connections before ${s} pods shut down`] },
  { when: /memory|oom|heap|leak/i, label: 'memory pressure', drafts: (s) => [`Alert on ${s} memory above 85% for 10 minutes`] },
  { when: /config|flag|misconfig/i, label: 'configuration change', drafts: (s) => [`Validate ${s} configuration changes in CI before rollout`] },
  { when: /dns|resolv/i, label: 'DNS failure', drafts: (s) => [`Add a synthetic DNS check for ${s} dependencies`] },
  { when: /timeout|latency|slow/i, label: 'timeouts and latency', drafts: (s) => [`Set and alert on a latency SLO for ${s}`] },
  { when: /session|in-memory|state/i, label: 'lost state', drafts: (s) => [`Move ${s} session state to a shared store`] },
];

const DUE_BY_SEVERITY: Record<Severity, number> = { SEV1: 14, SEV2: 21, SEV3: 30, SEV4: 45 };

const VERBS = new Set(['add', 'set', 'review', 'make', 'create', 'ensure', 'improve', 'write', 'move', 'name', 'require', 'reproduce']);
const content = (t: string) => new Set(concepts(t).filter((c) => !VERBS.has(c)));

/** Two titles are "the same fix" when most of their content concepts overlap (verbs ignored). */
function similar(a: string, b: string): boolean {
  const ca = content(a);
  const cb = content(b);
  const shared = [...ca].filter((x) => cb.has(x)).length;
  return shared / Math.max(1, Math.min(ca.size, cb.size)) >= 0.4;
}

/** The person who owned most fixes for incidents on the same services. */
export function suggestOwner(incident: Incident, incidents: Incident[], actions: ActionItem[]) {
  const sameService = new Set(
    incidents.filter((i) => i.key !== incident.key && i.services.some((s) => incident.services.includes(s))).map((i) => i.key),
  );
  const counts = new Map<string, { id: string; name?: string; n: number }>();
  for (const a of actions) {
    if (!sameService.has(a.incidentKey) || !a.ownerAccountId) continue;
    const c = counts.get(a.ownerAccountId) ?? { id: a.ownerAccountId, name: a.ownerName, n: 0 };
    c.n++;
    counts.set(a.ownerAccountId, c);
  }
  return [...counts.values()].sort((x, y) => y.n - x.n)[0];
}

export function draftActionItems(
  incident: Incident,
  incidents: Incident[],
  actions: ActionItem[],
  max = 5,
): DraftActionItem[] {
  const svc = incident.services[0] ?? 'the service';
  const text = [incident.rootCause, incident.summary, incident.description].filter(Boolean).join(' ');
  const existing = actions.filter((a) => incident.actionItemKeys.includes(a.key)).map((a) => a.title);
  const owner = suggestOwner(incident, incidents, actions);
  const due = DUE_BY_SEVERITY[incident.severity];
  const out: DraftActionItem[] = [];
  const add = (title: string, why: string, generic = false) => {
    if (out.length >= max) return;
    // Rule drafts skip anything an existing fix already covers; the generic checks are always offered.
    if (!generic && [...existing, ...out.map((d) => d.title)].some((t) => similar(t, title))) return;
    out.push({ title, why, suggestedOwnerAccountId: owner?.id, suggestedOwnerName: owner?.name, dueInDays: due });
  };
  for (const r of RULES) {
    if (out.length >= max - 2) break; // keep room for the two generic checks below
    const hit = text.match(r.when)?.[0];
    if (hit) for (const t of r.drafts(svc)) if (out.length < max - 2) add(t, `Root cause mentions "${hit.toLowerCase()}" (${r.label})`);
  }
  // Every incident gets a regression check and a detection check, the two fixes most often missing.
  add(`Add a regression test that reproduces "${incident.summary}"`, 'Every incident: prove the failure cannot come back unnoticed', true);
  if (incident.symptoms.length) {
    add(`Alert on ${incident.symptoms.slice(0, 2).join(' and ')} for ${svc} before users notice`, 'Every incident: detect the symptom earlier next time', true);
  }
  return out;
}
