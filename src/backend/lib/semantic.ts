// "Semantic-lite" text similarity, with no external model: words are stemmed, mapped to a
// shared concept when they are synonyms ("db", "database", "postgres" → database), and weighted
// by how rare they are across all incidents (IDF), so "checkout" counts for more than "error".
// Pure, deterministic and explainable, like the rest of the matcher.
import { tokenize } from './text';

/** Synonym groups for incident language. The first word names the concept. */
const SYNONYMS: string[][] = [
  ['timeout', 'timeouts', 'timing', 'timed', 'hang', 'hung', 'stall', 'stalled', 'unresponsive'],
  ['slow', 'latency', 'lag', 'delay', 'delayed', 'sluggish', 'degraded', 'degradation'],
  ['database', 'db', 'postgres', 'postgresql', 'mysql', 'rds', 'sql'],
  ['connection', 'connections', 'conn', 'conns', 'socket', 'sockets'],
  ['pool', 'pooling', 'saturated', 'saturation', 'exhausted', 'exhaustion'],
  ['outage', 'down', 'unavailable', 'offline', 'broken'],
  ['error', 'errors', 'failure', 'failures', 'fail', 'failed', 'failing', '5xx', '500', '502', '503', '504'],
  ['login', 'signin', 'sign-in', 'logon', 'auth', 'authentication', 'sso'],
  ['session', 'sessions', 'logout', 'logged'],
  ['certificate', 'cert', 'certs', 'tls', 'ssl', 'handshake'],
  ['email', 'emails', 'mail', 'smtp', 'inbox'],
  ['notification', 'notifications', 'push', 'alert'],
  ['deploy', 'deploys', 'deployment', 'rollout', 'release', 'restart', 'restarted'],
  ['queue', 'queues', 'backlog', 'consumer', 'consumers', 'worker', 'workers'],
  ['retry', 'retries', 'resend', 'resent', 'duplicate', 'duplicated', 'twice'],
  ['payment', 'payments', 'charge', 'charged', 'billing', 'billed', 'purchase', 'checkout'],
  ['memory', 'oom', 'heap', 'leak'],
  ['cpu', 'throttled', 'throttling'],
  ['disk', 'storage', 'volume'],
  ['dns', 'resolve', 'resolution'],
  ['credential', 'credentials', 'password', 'secret', 'secrets', 'token', 'key'],
  ['expired', 'expiry', 'expire', 'expires', 'rotation', 'rotated'],
  ['limit', 'limits', 'cap', 'capped', 'quota', 'max'],
  ['peak', 'spike', 'surge', 'load', 'traffic', 'sale'],
];

const CONCEPT = new Map<string, string>();
for (const group of SYNONYMS) for (const w of group) CONCEPT.set(w, group[0]!);

/** A small suffix stripper: enough to fold "timeouts", "exhausted" and "requests" onto one form. */
export function stem(word: string): string {
  let w = word;
  for (const suf of ['ations', 'ation', 'ings', 'ing', 'edly', 'ed', 'ies', 'es', 's']) {
    if (w.length - suf.length >= 4 && w.endsWith(suf)) {
      w = w.slice(0, -suf.length) + (suf === 'ies' ? 'y' : '');
      break;
    }
  }
  return w;
}

/** Words → concepts: synonyms first (on the raw word), then on the stem. */
export function concepts(text: string): string[] {
  return tokenize(text).map((t) => CONCEPT.get(t) ?? CONCEPT.get(stem(t)) ?? stem(t));
}

export type Idf = Map<string, number>;

/** Inverse document frequency over a corpus of texts (one per incident). Smoothed, so it is never 0. */
export function buildIdf(texts: string[]): Idf {
  const df = new Map<string, number>();
  for (const t of texts) for (const c of new Set(concepts(t))) df.set(c, (df.get(c) ?? 0) + 1);
  const n = texts.length;
  const idf: Idf = new Map();
  for (const [c, d] of df) idf.set(c, Math.log((1 + n) / (1 + d)) + 1);
  return idf;
}

function weighted(text: string, idf?: Idf): Map<string, number> {
  const v = new Map<string, number>();
  for (const c of concepts(text)) v.set(c, (v.get(c) ?? 0) + 1);
  if (idf) for (const [c, n] of v) v.set(c, n * (idf.get(c) ?? Math.log(2) + 1));
  return v;
}

/** Cosine similarity of concept vectors, TF-IDF weighted when an IDF table is given. */
export function semanticCosine(a: string, b: string, idf?: Idf): number {
  const va = weighted(a, idf);
  const vb = weighted(b, idf);
  if (!va.size || !vb.size) return 0;
  let dot = 0;
  for (const [c, x] of va) dot += x * (vb.get(c) ?? 0);
  const norm = (m: Map<string, number>) => Math.sqrt([...m.values()].reduce((s, x) => s + x * x, 0));
  return dot / (norm(va) * norm(vb));
}

/** The concepts two texts share, rarest first, for the match reason. */
export function sharedConcepts(a: string, b: string, idf?: Idf, max = 3): string[] {
  const cb = new Set(concepts(b));
  return [...new Set(concepts(a))]
    .filter((c) => cb.has(c))
    .sort((x, y) => (idf?.get(y) ?? 0) - (idf?.get(x) ?? 0))
    .slice(0, max);
}
