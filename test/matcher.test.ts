import { describe, expect, it } from 'vitest';
import { findMatches, scorePair } from '../src/backend/services/matcher';
import { cosine, jaccard } from '../src/backend/lib/text';
import { demoIncident, NOW, seedActions, seedIncidents } from './helpers';

const stageOf = (key: string) => seedActions().find((a) => a.key === key)?.stage;

describe('text helpers', () => {
  it('jaccard compares trimmed, lowercased values', () => {
    expect(jaccard([' Payments-API '], ['payments-api', 'auth']).score).toBe(0.5);
  });
  it('cosine ignores stop words', () => {
    expect(cosine('the and of', 'the and of')).toBe(0);
    expect(cosine('checkout timeout', 'checkout timeout')).toBeCloseTo(1);
  });
});

describe('demo moment', () => {
  const all = seedIncidents();
  const matches = findMatches(demoIncident(), all, { threshold: 0.5, now: NOW, actionStage: stageOf });

  it('INC-7 matches INC-3 strongly', () => {
    expect(matches).toHaveLength(1);
    expect(matches[0]!.pastIncidentKey).toBe('INC-3');
    expect(matches[0]!.score).toBeGreaterThanOrEqual(0.8);
    expect(matches[0]!.reasons.map((r) => r.detail)).toEqual([
      'Same service: payments-api',
      'Shared symptoms: timeout, db-pool',
      'Similar wording in summary and root cause',
    ]);
  });

  it('lists both unverified INC-3 fixes', () => {
    expect(matches[0]!.unresolvedActionKeys).toEqual(['ENG-41', 'ENG-42']);
  });

  it('INC-4 shares the service but stays below the threshold', () => {
    const s = scorePair(demoIncident(), all.find((i) => i.key === 'INC-4')!).score;
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(0.5);
  });
});

describe('seeding does not raise false alerts', () => {
  it('no seeded incident matches an earlier one, with a margin', () => {
    const all = seedIncidents();
    for (const n of all) {
      for (const p of all) {
        if (p.occurredAt >= n.occurredAt) continue;
        expect(scorePair(n, p).score, `${n.key} vs ${p.key}`).toBeLessThanOrEqual(0.46);
      }
    }
  });
});

describe('matcher rules', () => {
  it('a shared service is required', () => {
    const [a, b] = seedIncidents();
    expect(scorePair({ ...a!, symptoms: b!.symptoms }, b!).score).toBe(0);
  });
  it('only compares incidents created earlier, and skips itself', () => {
    const all = seedIncidents();
    const inc3 = all.find((i) => i.key === 'INC-3')!;
    const later = { ...demoIncident(), occurredAt: '2026-01-01T00:00:00Z' };
    expect(findMatches(later, all, { threshold: 0, now: NOW, actionStage: stageOf })).toEqual([]);
    expect(findMatches(inc3, [inc3], { threshold: 0, now: NOW, actionStage: stageOf })).toEqual([]);
  });
  it('keeps feedback and alertedAt from a previous run', () => {
    const prev = findMatches(demoIncident(), seedIncidents(), { threshold: 0.5, now: NOW, actionStage: stageOf });
    prev[0]!.feedback = 'confirmed';
    prev[0]!.alertedAt = NOW;
    const again = findMatches(demoIncident(), seedIncidents(), { threshold: 0.5, now: 'later', actionStage: stageOf, previous: prev });
    expect(again[0]).toMatchObject({ feedback: 'confirmed', alertedAt: NOW, createdAt: NOW });
  });
  it('returns at most 3, best first', () => {
    const base = seedIncidents()[2]!;
    const pasts = [1, 2, 3, 4].map((n) => ({ ...base, key: `INC-${n}`, occurredAt: `2026-01-0${n}T00:00:00Z` }));
    const m = findMatches(demoIncident(), pasts, { threshold: 0.5, now: NOW, actionStage: () => 'VERIFIED' });
    expect(m).toHaveLength(3);
    expect(m.every((x) => x.unresolvedActionKeys.length === 0)).toBe(true);
  });
});

describe('semantic matching (add-on)', () => {
  it('folds synonyms and stems onto one concept', async () => {
    const { concepts, semanticCosine } = await import('../src/backend/lib/semantic');
    expect(concepts('DB connections saturated')).toEqual(['database', 'connection', 'pool']);
    expect(semanticCosine('database connection pool exhausted', 'db conns saturated')).toBeGreaterThan(0.9);
    expect(cosine('database connection pool exhausted', 'db conns saturated')).toBe(0);
  });
  it('keeps the demo apart at the recommended 0.55 threshold', () => {
    const all = [...seedIncidents(), demoIncident()];
    const m = findMatches(demoIncident(), all, { threshold: 0.55, now: NOW, actionStage: stageOf, semantic: true });
    expect(m.map((x) => x.pastIncidentKey)).toEqual(['INC-3']);
    expect(m[0]!.score).toBeGreaterThan(0.9);
    expect(m[0]!.reasons[2]!.detail).toMatch(/\(.*database.*\)/);
    for (const n of seedIncidents()) {
      expect(findMatches(n, seedIncidents(), { threshold: 0.55, now: NOW, actionStage: stageOf, semantic: true })).toEqual([]);
    }
  });
  it('reports verified past fixes as ineffective when the failure recurs', () => {
    const m = findMatches(demoIncident(), seedIncidents(), { threshold: 0.4, now: NOW, actionStage: stageOf });
    const inc4 = m.find((x) => x.pastIncidentKey === 'INC-4')!;
    expect(inc4.ineffectiveFixKeys).toEqual(['ENG-44']);
    expect(inc4.unresolvedActionKeys).toEqual([]);
  });
});
