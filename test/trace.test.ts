import { describe, expect, it } from 'vitest';
import type { IncidentRow } from '../src/shared/types';
import { gapText, stripLayout } from '../ui/src/traceLayout';

const row = (key: string, at: string, matchedKeys: string[] = []): IncidentRow => ({
  key, summary: key, description: '', services: ['payments-api'], symptoms: [], severity: 'SEV2',
  occurredAt: at, actionItemKeys: [], url: `https://x/browse/${key}`, matchCount: matchedKeys.length, matchedKeys,
});

describe('recurrence trace layout', () => {
  it('describes the gap between two incidents', () => {
    expect(gapText('2026-05-24T00:00:00Z', '2026-12-20T00:00:00Z')).toBe('after 7 months');
    expect(gapText('2026-12-01T00:00:00Z', '2026-12-13T00:00:00Z')).toBe('after 12 days');
    expect(gapText('2026-12-01T00:00:00Z', '2026-12-01T05:00:00Z')).toBeUndefined();
    expect(gapText(undefined, '2026-12-01T00:00:00Z')).toBeUndefined();
    expect(gapText('2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z')).toBeUndefined();
  });

  it('places incidents by date and draws an arc only for matches whose both ends are shown', () => {
    const l = stripLayout([
      row('INC-7', '2026-12-20T00:00:00Z', ['INC-3', 'INC-99']),
      row('INC-3', '2026-05-24T00:00:00Z'),
      row('INC-1', '2026-02-23T00:00:00Z'),
    ]);
    const x = Object.fromEntries(l.nodes.map((n) => [n.key, n.x]));
    expect(x['INC-1']).toBeCloseTo(3);
    expect(x['INC-7']).toBeCloseTo(97);
    expect(x['INC-1']).toBeLessThan(x['INC-3']);
    expect(l.arcs).toEqual([expect.objectContaining({ from: 'INC-7', to: 'INC-3' })]);
    expect(l.nodes.filter((n) => n.matched).map((n) => n.key).sort()).toEqual(['INC-3', 'INC-7']);
    expect(l.ticks.length).toBeGreaterThan(3);
    expect(l.ticks.length).toBeLessThanOrEqual(8);
  });

  it('handles empty data, and spaces same-day incidents evenly in key order with no month ticks', () => {
    expect(stripLayout([]).nodes).toEqual([]);
    const l = stripLayout([
      row('INC-10', '2026-12-01T00:00:00Z', ['INC-2']),
      row('INC-2', '2026-12-01T00:00:00Z'),
      row('INC-3', '2026-12-01T00:00:00Z'),
    ]);
    expect(l.nodes.map((n) => [n.key, Math.round(n.x)])).toEqual([['INC-2', 3], ['INC-3', 50], ['INC-10', 97]]);
    expect(l.ticks).toEqual([]);
    expect(l.arcs).toEqual([expect.objectContaining({ x1: 97, x2: 3 })]);
  });
});
