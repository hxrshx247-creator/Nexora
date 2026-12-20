// Add-on 8: trends and service scorecards. Pure.
import type { ActionItem, Incident, MonthTrend, RecurrenceMatch, ServiceScorecard, Trends } from '../../shared/types';
import { round2 } from '../lib/text';
import { isIneffective } from './ladder';

export function lastMonths(now: string, n: number): string[] {
  const d = new Date(now);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(m.toISOString().slice(0, 7));
  }
  return out;
}

/** Done by its due date (end of that day, UTC). Unknown when it has no due date or resolution date. */
export function onTime(a: ActionItem): boolean | null {
  if (!a.isDone || !a.dueDate || !a.resolvedAt) return null;
  return a.resolvedAt.slice(0, 10) <= a.dueDate.slice(0, 10);
}

export function computeTrends(
  incidents: Incident[],
  actions: ActionItem[],
  matches: RecurrenceMatch[],
  now: string,
  months = 6,
): Trends {
  const recurred = new Set(matches.filter((m) => m.feedback !== 'dismissed').map((m) => m.newIncidentKey));
  const monthKeys = lastMonths(now, months);
  const monthRows: MonthTrend[] = monthKeys.map((month) => {
    const inMonth = incidents.filter((i) => i.occurredAt.slice(0, 7) === month);
    return { month, incidents: inMonth.length, recurrences: inMonth.filter((i) => recurred.has(i.key)).length };
  });

  const services = [...new Set(incidents.flatMap((i) => i.services))];
  const scorecards: ServiceScorecard[] = services.map((service) => {
    const inc = incidents.filter((i) => i.services.includes(service));
    const keys = new Set(inc.map((i) => i.key));
    const fixes = actions.filter((a) => keys.has(a.incidentKey));
    const done = fixes.filter((a) => a.isDone);
    const timed = done.map(onTime).filter((x): x is boolean => x !== null);
    return {
      service,
      incidents: inc.length,
      recurrences: inc.filter((i) => recurred.has(i.key)).length,
      fixes: fixes.length,
      completionRate: fixes.length ? round2(done.length / fixes.length) : 0,
      onTimeRate: timed.length ? round2(timed.filter(Boolean).length / timed.length) : null,
      verificationRate: done.length ? round2(done.filter((a) => a.stage === 'VERIFIED').length / done.length) : 0,
      atRisk: fixes.filter((a) => a.stage === 'OVERDUE' || a.stage === 'CLOSED_NO_EVIDENCE').length,
      ineffectiveFixes: fixes.filter(isIneffective).length,
    };
  });
  scorecards.sort((a, b) => b.incidents - a.incidents || b.atRisk - a.atRisk || a.service.localeCompare(b.service));

  return {
    months: monthRows,
    services: scorecards,
    recurrenceRate: incidents.length ? round2(incidents.filter((i) => recurred.has(i.key)).length / incidents.length) : 0,
  };
}
