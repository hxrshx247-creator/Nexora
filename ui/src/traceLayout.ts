/** Pure layout for the recurrence trace graphics (kept apart from React so it can be unit-tested). */
import type { IncidentRow } from '../../src/shared/types';

const DAY = 86_400_000;

/** "after 9 months", "after 12 days", "the same day". */
export function gapText(fromIso?: string, toIso?: string): string | undefined {
  if (!fromIso || !toIso) return undefined;
  const days = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY);
  if (!Number.isFinite(days) || days < 0) return undefined;
  if (days === 0) return 'the same day';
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
  const times = dated.map((r) => Date.parse(r.occurredAt));
  let lo = Math.min(...times);
  let hi = Math.max(...times);
  if (hi - lo < 14 * DAY) {
    lo -= 7 * DAY;
    hi += 7 * DAY;
  }
  const PAD = 3;
  const xOf = (t: number) => PAD + ((t - lo) / (hi - lo)) * (100 - 2 * PAD);
  const pos = new Map(dated.map((r) => [r.key, xOf(Date.parse(r.occurredAt))]));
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
  const d = new Date(lo);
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

