/** Pure layout for the recurrence trace graphics (kept apart from React so it can be unit-tested). */
import type { IncidentRow } from '../../src/shared/types';

const DAY = 86_400_000;
const keyNum = (k: string) => Number(k.split('-').pop()) || 0;

/** "after 9 months", "after 12 days", "the same day". */
export function gapText(fromIso?: string, toIso?: string): string | undefined {
  if (!fromIso || !toIso) return undefined;
  const days = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY);
  if (!Number.isFinite(days) || days < 0) return undefined;
  if (days === 0) return undefined; // same day: nothing worth saying, and a fresh demo site has only that
  if (days < 45) return `after ${days} day${days === 1 ? '' : 's'}`;
  const months = Math.round(days / 30.44);
  if (months < 24) return `after ${months} months`;
  return `after ${Math.round(days / 365)} years`;
}

export interface StripLayout {
  nodes: { key: string; x: number; matched: boolean; summary: string; url: string; at: string }[];
  arcs: { from: string; to: string; x1: number; x2: number; h: number }[];
  ticks: { x: number; label: string }[];
}

/** Places incidents on 0..100 by date and draws an arc for each live match whose both ends are shown. */
export function stripLayout(rows: IncidentRow[]): StripLayout {
  const dated = rows.filter((r) => Number.isFinite(Date.parse(r.occurredAt)));
  if (!dated.length) return { nodes: [], arcs: [], ticks: [] };
  // Oldest first; same-time incidents keep their key order (INC-2 before INC-10).
  dated.sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || keyNum(a.key) - keyNum(b.key));
  const times = dated.map((r) => Date.parse(r.occurredAt));
  const lo = times[0];
  const hi = times[times.length - 1];
  const PAD = 3;
  // Spread over less than a month (e.g. a freshly seeded site): space incidents evenly in order instead,
  // or they would all sit on one spot. Then there are no month ticks, since x is no longer time.
  const byRank = hi - lo < 30 * DAY;
  const span = 100 - 2 * PAD;
  const xOf = (t: number) => PAD + ((t - lo) / (hi - lo)) * span;
  const pos = new Map(
    dated.map((r, i) => [r.key, byRank ? PAD + (dated.length > 1 ? (i / (dated.length - 1)) * span : span / 2) : xOf(times[i])]),
  );
  const linked = new Set<string>();
  const arcs: StripLayout['arcs'] = [];
  for (const r of dated) {
    for (const past of r.matchedKeys ?? []) {
      const x2 = pos.get(past);
      if (x2 === undefined) continue;
      const x1 = pos.get(r.key)!;
      linked.add(r.key).add(past);
      arcs.push({ from: r.key, to: past, x1, x2, h: Math.min(1, 0.35 + Math.abs(x1 - x2) / 60) });
    }
  }
  const ticks: StripLayout['ticks'] = [];
  const d = new Date(byRank ? hi + 1 : lo);
  const cursor = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const months: Date[] = [];
  while (cursor.getTime() <= hi) {
    months.push(new Date(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  const every = Math.max(1, Math.ceil(months.length / 8));
  months.forEach((m, i) => {
    if (i % every) return;
    ticks.push({ x: xOf(m.getTime()), label: m.toLocaleDateString(undefined, { month: 'short' }) });
  });
  return {
    nodes: dated.map((r) => ({ key: r.key, x: pos.get(r.key)!, matched: linked.has(r.key), summary: r.summary, url: r.url, at: r.occurredAt })),
    arcs,
    ticks,
  };
}

