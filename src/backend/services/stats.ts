// Dashboard numbers. Pure.
import type { ActionItem, DashboardStats, Incident, LadderStage, RecurrenceMatch } from '../../shared/types';
import { LADDER_STAGES, RISK_ORDER } from '../../shared/types';
import { round2 } from '../lib/text';

export function computeStatsFrom(incidents: Incident[], actions: ActionItem[], matches: RecurrenceMatch[]): DashboardStats {
  const actionsByStage = Object.fromEntries(LADDER_STAGES.map((s) => [s, 0])) as Record<LadderStage, number>;
  for (const a of actions) actionsByStage[a.stage]++;
  const done = actions.filter((a) => a.isDone).length;
  const live = matches.filter((m) => m.feedback !== 'dismissed');

  // A service "recurs" once per live match whose new incident uses it.
  const byKey = new Map(incidents.map((i) => [i.key, i]));
  const counts = new Map<string, number>();
  for (const m of live) {
    for (const s of byKey.get(m.newIncidentKey)?.services ?? []) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return {
    incidentCount: incidents.length,
    recurrenceCount: live.length,
    actionsByStage,
    completionRate: actions.length ? round2(done / actions.length) : 0,
    verificationRate: done ? round2(actionsByStage.VERIFIED / done) : 0,
    topRecurringServices: [...counts]
      .map(([service, count]) => ({ service, count }))
      .sort((a, b) => b.count - a.count || a.service.localeCompare(b.service))
      .slice(0, 5),
    ineffectiveFixCount: actions.filter((a) => a.stage === 'VERIFIED' && !!a.recurredIn?.length).length,
  };
}

export function sortByRisk(actions: ActionItem[]): ActionItem[] {
  const rank = (s: LadderStage) => RISK_ORDER.indexOf(s);
  return [...actions].sort(
    (a, b) => rank(a.stage) - rank(b.stage) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.key.localeCompare(b.key),
  );
}
