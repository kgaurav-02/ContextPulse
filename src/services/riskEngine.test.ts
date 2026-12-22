import { describe, it, expect } from 'vitest';
import { scoreShipConfidence, ContextBundle } from './riskEngine';
import { FIXTURES } from '../../scripts/seed/fixtures';

describe('scoreShipConfidence', () => {
  it('scores a clean issue as LOW with score 100', () => {
    const result = scoreShipConfidence(FIXTURES.lowRisk);
    expect(result.score).toBe(100);
    expect(result.tier).toBe('LOW');
    expect(result.reasons.filter(r => r.points !== 0)).toHaveLength(0);
  });

  it('scores a medium-risk issue as MEDIUM with score 75', () => {
    const result = scoreShipConfidence(FIXTURES.mediumRisk);
    expect(result.score).toBe(75);
    expect(result.tier).toBe('MEDIUM');
  });

  it('scores the high-risk issue as HIGH with score 20 after caps', () => {
    const result = scoreShipConfidence(FIXTURES.highRisk);
    expect(result.score).toBe(20);
    expect(result.tier).toBe('HIGH');
  });

  it('reasons sum to the final score', () => {
    const result = scoreShipConfidence(FIXTURES.highRisk);
    const total = result.reasons.reduce((sum, r) => sum + r.points, 0);
    expect(100 + total).toBe(result.score);
  });

  it('does not penalize a spec when development start is unknown', () => {
    const bundle: ContextBundle = {
      ...FIXTURES.lowRisk,
      issue: { ...FIXTURES.lowRisk.issue, inProgressAt: null },
    };
    const result = scoreShipConfidence(bundle);
    expect(result.score).toBe(100);
    expect(result.reasons.some(r => r.message.includes('start unknown'))).toBe(true);
  });

  it('flags a spec updated after development started', () => {
    const result = scoreShipConfidence(FIXTURES.highRisk);
    expect(result.reasons.some(r => r.message.includes('updated after development started'))).toBe(true);
  });

  it('keeps the score within 0-100 under extreme inputs', () => {
    const worst: ContextBundle = {
      ...FIXTURES.highRisk,
      incidents: Array.from({ length: 10 }, (_, i) => ({
        key: `INC-${i}`, url: '#', priority: 'P1' as const, status: 'open' as const,
      })),
      blockers: Array.from({ length: 10 }, (_, i) => ({ key: `BLK-${i}`, url: '#' })),
    };
    const result = scoreShipConfidence(worst);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('caps incident deductions at 40 when there are three open incidents', () => {
    const bundle: ContextBundle = {
      ...FIXTURES.lowRisk,
      incidents: Array.from({ length: 3 }, (_, i) => ({
        key: `SD-${i}`, url: '#', priority: 'P1' as const, status: 'open' as const,
      })),
    };
    const result = scoreShipConfidence(bundle);
    expect(result.score).toBe(60);
    expect(result.tier).toBe('MEDIUM');
  });

  it('caps blocker deductions at 30 when there are four blockers', () => {
    const bundle: ContextBundle = {
      ...FIXTURES.lowRisk,
      blockers: Array.from({ length: 4 }, (_, i) => ({ key: `BLK-${i}`, url: '#' })),
    };
    const result = scoreShipConfidence(bundle);
    expect(result.score).toBe(70);
    expect(result.tier).toBe('MEDIUM');
  });
});
