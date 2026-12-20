// Mock resolvers for building the UI without Forge (contract: "Frontend starts with mocks.ts").
// They return exactly the resolver shapes, computed from the seed data with the real matcher and
// ladder, so the screens show what the live app will show. Pure: no Forge imports.
import type {
  ActionItem,
  AppConfig,
  DashboardStats,
  Incident,
  IncidentView,
  LadderStage,
  RecurrenceMatch,
  DigestResult,
  DraftActionItem,
  Result,
} from '../shared/types';
import { DEFAULT_CONFIG } from '../shared/types';
import { DEMO_INCIDENT, SEED_ACTIONS, SEED_INCIDENTS, dueDateFrom } from '../shared/seed-data';
import { computeLadder } from '../backend/services/ladder';
import { findMatches } from '../backend/services/matcher';
import { computeStatsFrom, sortByRisk } from '../backend/services/stats';
import { computeTrends } from '../backend/services/trends';
import { draftActionItems } from '../backend/services/drafts';
import { digestTitle } from '../backend/services/digest';

const SITE = 'https://shopline.atlassian.net';
const browse = (k: string) => `${SITE}/browse/${k}`;
const OWNERS = ['Priya Nair', 'Marcus Lee', 'Ana Souza'];

export function buildMockData(now = new Date()) {
  const iso = now.toISOString();
  const day = 86_400_000;
  const incidents: Incident[] = SEED_INCIDENTS.map((s, i) => ({
    key: s.key,
    summary: s.summary,
    description: s.description,
    services: s.services,
    symptoms: s.symptoms,
    severity: s.severity,
    occurredAt: new Date(now.getTime() - (300 - i * 45) * day).toISOString(),
    rootCause: s.rootCause,
    postmortemPageId: String(1000 + i),
    actionItemKeys: s.actionKeys,
    url: browse(s.key),
  }));
  incidents.push({ ...DEMO_INCIDENT, occurredAt: new Date(now.getTime() - 3600_000).toISOString(), actionItemKeys: [], url: browse(DEMO_INCIDENT.key) });

  const actions: ActionItem[] = SEED_ACTIONS.map((s, i) => {
    const base = {
      key: s.key,
      dueDate: s.dueInDays === undefined ? undefined : dueDateFrom(now, s.dueInDays),
      jiraStatus: s.done ? 'Done' : i % 2 ? 'In Progress' : 'To Do',
      isDone: s.done,
      labels: ['postmortem-action', ...(s.verified ? ['verified'] : [])],
      prs: s.pr
        ? [{
            provider: 'github' as const,
            repo: 'shopline/platform',
            number: 112 + i,
            state: s.pr === 'merged' ? ('MERGED' as const) : ('OPEN' as const),
            mergedAt: s.pr === 'merged' ? new Date(now.getTime() - 200 * day).toISOString() : undefined,
            url: `https://github.com/shopline/platform/pull/${112 + i}`,
          }]
        : [],
      fixVersion: s.fixVersion ? { name: s.fixVersion === 'released' ? '2026.11' : '2027.01', released: s.fixVersion === 'released' } : undefined,
      url: browse(s.key),
    };
    const { stage, evidence } = computeLadder(base, iso);
    const owner = OWNERS[i % OWNERS.length]!;
    return { ...base, incidentKey: s.incidentKey, title: s.title, ownerAccountId: `acc-${i % 3}`, ownerName: owner, stage, evidence, lastCheckedAt: iso };
  });

  const stage = new Map(actions.map((a) => [a.key, a.stage]));
  const matches: Record<string, RecurrenceMatch[]> = {};
  for (const n of incidents) {
    matches[n.key] = findMatches(n, incidents, { threshold: DEFAULT_CONFIG.matchThreshold, now: iso, actionStage: (k) => stage.get(k) });
  }
  return { incidents, actions, matches };
}

type Handler = (payload: Record<string, any>) => unknown;

/** A stateful mock backend: feedback, notifications and config persist for the page's lifetime. */
export function createMockBackend(opts: { configured?: boolean } = {}) {
  const data = buildMockData();
  let config: AppConfig | null = opts.configured === false ? null : { ...DEFAULT_CONFIG, prRepo: 'shopline/platform' };
  const need = () => {
    if (!config) throw { code: 'NOT_CONFIGURED', message: 'Nexora is not configured yet.' };
  };
  const pastActions = (k: string) => data.actions.filter((a) => a.incidentKey === k);
  const incident = (k: string) => data.incidents.find((i) => i.key === k);

  const handlers: Record<string, Handler> = {
    getConfig: () => config,
    saveConfig: (p) => (config = { ...(p as AppConfig) }),
    getIncidentView: (p): IncidentView => {
      need();
      const inc = incident(p.issueKey);
      if (!inc) throw { code: 'NOT_FOUND', message: `${p.issueKey} has not been ingested yet. Press Re-check.` };
      return {
        incident: inc,
        postmortem: inc.postmortemPageId
          ? { pageId: inc.postmortemPageId, title: `Postmortem: ${inc.key} ${inc.summary}`, incidentKey: inc.key, rootCause: inc.rootCause ?? '', actionItemKeys: inc.actionItemKeys, url: `${SITE}/wiki/spaces/SRE/pages/${inc.postmortemPageId}`, parsedAt: new Date().toISOString() }
          : undefined,
        matches: (data.matches[inc.key] ?? []).map((m) => ({ ...m, pastActions: pastActions(m.pastIncidentKey), pastOccurredAt: incident(m.pastIncidentKey)?.occurredAt })),
      };
    },
    runMatch: (p) => (need(), data.matches[p.issueKey] ?? []),
    refreshActionItem: (p) => {
      need();
      const a = data.actions.find((x) => x.key === p.actionKey);
      if (!a) throw { code: 'NOT_FOUND', message: `No action item ${p.actionKey}` };
      a.lastCheckedAt = new Date().toISOString();
      return a;
    },
    setMatchFeedback: (p) => {
      need();
      const m = (data.matches[p.newIncidentKey] ?? []).find((x) => x.pastIncidentKey === p.pastIncidentKey);
      if (!m) throw { code: 'NOT_FOUND', message: 'No such match' };
      m.feedback = p.feedback;
      return m;
    },
    notifyOwners: (p) => {
      need();
      const m = (data.matches[p.newIncidentKey] ?? []).find((x) => x.pastIncidentKey === p.pastIncidentKey);
      if (!m) throw { code: 'NOT_FOUND', message: 'No such match' };
      m.alertedAt = new Date().toISOString();
      const owners = pastActions(m.pastIncidentKey).filter((a) => m.unresolvedActionKeys.includes(a.key)).map((a) => a.ownerAccountId!);
      return { commentUrl: `${browse(p.newIncidentKey)}?focusedCommentId=10001`, mentioned: [...new Set(owners)] };
    },
    listActionItems: (p) => {
      need();
      const stages = p.stage as LadderStage[] | undefined;
      const svc = p.service as string | undefined;
      return sortByRisk(
        data.actions.filter(
          (a) =>
            (!stages?.length || stages.includes(a.stage)) &&
            (p.ineffective !== true || (a.stage === 'VERIFIED' && !!a.recurredIn?.length)) &&
            (!svc || incident(a.incidentKey)?.services.includes(svc)),
        ),
      );
    },
    listIncidents: (p) => {
      need();
      return [...data.incidents]
        .filter((i) => !p.service || i.services.includes(p.service))
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .slice(0, p.limit ?? 50)
        .map((i) => {
          const live = (data.matches[i.key] ?? []).filter((m) => m.feedback !== 'dismissed');
          return { ...i, matchCount: live.length, matchedKeys: live.map((m) => m.pastIncidentKey) };
        });
    },
    getDashboardStats: (): DashboardStats => (need(), computeStatsFrom(data.incidents, data.actions, Object.values(data.matches).flat())),
    getTrends: (p) => {
      need();
      return computeTrends(data.incidents, data.actions, Object.values(data.matches).flat(), new Date().toISOString(), p.months ?? 6);
    },
    draftActionItems: (p): DraftActionItem[] => {
      need();
      const inc = incident(p.issueKey);
      if (!inc) throw { code: 'NOT_FOUND', message: `${p.issueKey} has not been ingested yet. Press Re-check.` };
      return draftActionItems(inc, data.incidents, data.actions);
    },
    createActionItems: (p) => {
      need();
      const inc = incident(p.issueKey)!;
      const drafts = p.drafts as DraftActionItem[];
      const now = new Date();
      const created = drafts.map((d, i): ActionItem => {
        const base = {
          key: `ENG-${60 + data.actions.length + i}`,
          dueDate: dueDateFrom(now, d.dueInDays),
          jiraStatus: 'To Do',
          isDone: false,
          labels: ['postmortem-action'],
          prs: [],
          url: browse(`ENG-${60 + data.actions.length + i}`),
        };
        const { stage, evidence } = computeLadder(base, now.toISOString());
        return { ...base, incidentKey: inc.key, title: d.title, ownerAccountId: d.suggestedOwnerAccountId, ownerName: d.suggestedOwnerName, stage, evidence, lastCheckedAt: now.toISOString() };
      });
      data.actions.push(...created);
      inc.actionItemKeys = [...inc.actionItemKeys, ...created.map((a) => a.key)];
      return created;
    },
    publishDigest: (): DigestResult => {
      need();
      return { pageId: '5001', url: `${SITE}/wiki/spaces/SRE/pages/5001`, title: digestTitle(new Date().toISOString()), created: true };
    },
    loadDemoData: () => (need(), { done: true, created: ['ENG-1 Validate full chain before cert rotation', 'INC-1 Login failures after cert rotation', 'Postmortem page: Postmortem: INC-1 Login failures after cert rotation'], counts: { fixes: 11, incidents: 6, pages: 6 } }),
    syncAll: () => (need(), { incidents: data.incidents.length, postmortems: 6, actions: data.actions.length }),
  };

  return async function invokeMock<T>(name: string, payload: Record<string, unknown> = {}): Promise<Result<T>> {
    await new Promise((r) => setTimeout(r, 250));
    const h = handlers[name];
    if (!h) return { ok: false, error: { code: 'NOT_FOUND', message: `Unknown resolver ${name}` } };
    try {
      return { ok: true, data: structuredClone(h(payload)) as T };
    } catch (e: any) {
      return { ok: false, error: { code: e?.code ?? 'UPSTREAM_ERROR', message: e?.message ?? String(e) } };
    }
  };
}
