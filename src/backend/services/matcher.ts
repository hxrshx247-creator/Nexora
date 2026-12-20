// Deterministic recurrence matcher. Pure: takes incidents in, returns matches out.
// score = 0.45 J(services) + 0.35 J(symptoms) + 0.20 cos(text_N, text_P), gated on a shared service.
import type { Incident, MatchReason, RecurrenceMatch } from '../../shared/types';
import { cosine, jaccard, round2 } from '../lib/text';
import { buildIdf, semanticCosine, sharedConcepts, type Idf } from '../lib/semantic';

export const WEIGHTS = { service: 0.45, symptom: 0.35, text: 0.2 } as const;
export const TOP_N = 3;

export interface ScoredPair {
  score: number;
  reasons: MatchReason[];
}

export function incidentText(i: Incident, includeRootCause: boolean): string {
  return [i.summary, i.description, includeRootCause ? i.rootCause ?? '' : ''].join('\n');
}

export interface TextOptions {
  /** Use stemming, synonyms and rare-word weighting for the text factor (add-on 4). */
  semantic?: boolean;
  idf?: Idf;
}

export function scorePair(n: Incident, p: Incident, text_: TextOptions = {}): ScoredPair {
  const svc = jaccard(n.services, p.services);
  if (svc.score === 0) return { score: 0, reasons: [] }; // gate: a shared service is required
  const sym = jaccard(n.symptoms, p.symptoms);
  const tn = incidentText(n, false);
  const tp = incidentText(p, true);
  const text = text_.semantic ? semanticCosine(tn, tp, text_.idf) : cosine(tn, tp);

  const reasons: MatchReason[] = [];
  const sv = WEIGHTS.service * svc.score;
  const sy = WEIGHTS.symptom * sym.score;
  const tx = WEIGHTS.text * text;
  reasons.push({
    factor: 'service',
    weight: round2(sv),
    detail: `Same service${svc.shared.length > 1 ? 's' : ''}: ${svc.shared.join(', ')}`,
  });
  if (sy > 0) {
    reasons.push({ factor: 'symptom', weight: round2(sy), detail: `Shared symptoms: ${sym.shared.join(', ')}` });
  }
  if (tx > 0) {
    reasons.push({
      factor: 'text',
      weight: round2(tx),
      detail: textDetail(tn, tp, !!p.rootCause, text_),
    });
  }
  return { score: round2(sv + sy + tx), reasons };
}

function textDetail(tn: string, tp: string, hasRootCause: boolean, o: TextOptions): string {
  const base = hasRootCause ? 'Similar wording in summary and root cause' : 'Similar wording in summary';
  if (!o.semantic) return base;
  const shared = sharedConcepts(tn, tp, o.idf);
  return shared.length ? `${base} (${shared.join(', ')})` : base;
}

export interface MatchOptions {
  threshold: number;
  now: string;
  /** Past action items by key, so we can list the ones that are not VERIFIED. */
  actionStage: (key: string) => string | undefined;
  /** Existing matches for the new incident, so feedback and alertedAt survive a re-check. */
  previous?: RecurrenceMatch[];
  /** Add-on 4: semantic text factor. The IDF table is built from `all` when not given. */
  semantic?: boolean;
}

export function findMatches(n: Incident, all: Incident[], opts: MatchOptions): RecurrenceMatch[] {
  const prev = new Map((opts.previous ?? []).map((m) => [m.pastIncidentKey, m]));
  const candidates = all.filter((p) => p.key !== n.key && p.occurredAt < n.occurredAt);
  const textOpts: TextOptions = opts.semantic
    ? { semantic: true, idf: buildIdf(all.map((i) => incidentText(i, true))) }
    : {};
  return candidates
    .map((p) => ({ p, ...scorePair(n, p, textOpts) }))
    .filter((x) => x.score > 0 && x.score >= opts.threshold)
    .sort((a, b) => b.score - a.score || b.p.occurredAt.localeCompare(a.p.occurredAt))
    .slice(0, TOP_N)
    .map(({ p, score, reasons }) => {
      const old = prev.get(p.key);
      return {
        newIncidentKey: n.key,
        pastIncidentKey: p.key,
        pastSummary: p.summary,
        score,
        reasons,
        unresolvedActionKeys: p.actionItemKeys.filter((k) => opts.actionStage(k) !== 'VERIFIED'),
        ineffectiveFixKeys: p.actionItemKeys.filter((k) => opts.actionStage(k) === 'VERIFIED'),
        feedback: old?.feedback ?? null,
        alertedAt: old?.alertedAt,
        createdAt: old?.createdAt ?? opts.now,
      };
    });
}
