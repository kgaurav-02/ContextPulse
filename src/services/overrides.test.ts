import { describe, it, expect } from 'vitest';
import {
  appendOverrideHistory,
  buildOverrideRecord,
  isOverrideStale,
  MAX_OVERRIDE_HISTORY,
  validateOverrideRequest,
  type OverrideRecord,
} from './overrides';

const VALID_REASON = 'Payments team verified canary rollout is healthy.';

describe('validateOverrideRequest', () => {
  it('allows MEDIUM and HIGH tiers with valid input', () => {
    expect(
      validateOverrideRequest({
        tier: 'MEDIUM',
        reason: VALID_REASON,
        approverAccountId: 'user-reviewer',
        assigneeAccountId: 'user-owner',
      })
    ).toEqual({ ok: true });

    expect(
      validateOverrideRequest({
        tier: 'HIGH',
        reason: VALID_REASON,
        approverAccountId: 'user-reviewer',
        assigneeAccountId: 'user-owner',
      })
    ).toEqual({ ok: true });
  });

  it('rejects LOW tier with the "Nothing to override" message', () => {
    const res = validateOverrideRequest({
      tier: 'LOW',
      reason: VALID_REASON,
      approverAccountId: 'user-reviewer',
      assigneeAccountId: 'user-owner',
    });
    expect(res.ok).toBe(false);
    if ('error' in res) {
      expect(res.error).toContain('Nothing to override: this issue is already Safe to ship.');
    }
  });

  it('rejects when assignee equals approver and allows different or unassigned', () => {
    const same = validateOverrideRequest({
      tier: 'HIGH',
      reason: VALID_REASON,
      approverAccountId: 'user-1',
      assigneeAccountId: 'user-1',
    });
    expect(same.ok).toBe(false);

    expect(
      validateOverrideRequest({
        tier: 'HIGH',
        reason: VALID_REASON,
        approverAccountId: 'user-1',
        assigneeAccountId: 'user-2',
      })
    ).toEqual({ ok: true });

    expect(
      validateOverrideRequest({
        tier: 'HIGH',
        reason: VALID_REASON,
        approverAccountId: 'user-1',
        assigneeAccountId: null,
      })
    ).toEqual({ ok: true });
  });

  it('enforces a trimmed minimum length of 20 characters', () => {
    const nineteen = 'a'.repeat(19);
    const twenty = 'a'.repeat(20);

    expect(
      validateOverrideRequest({
        tier: 'MEDIUM',
        reason: nineteen,
        approverAccountId: 'user-1',
        assigneeAccountId: 'user-2',
      }).ok
    ).toBe(false);

    expect(
      validateOverrideRequest({
        tier: 'MEDIUM',
        reason: `   ${nineteen}   `,
        approverAccountId: 'user-1',
        assigneeAccountId: 'user-2',
      }).ok
    ).toBe(false);

    expect(
      validateOverrideRequest({
        tier: 'MEDIUM',
        reason: twenty,
        approverAccountId: 'user-1',
        assigneeAccountId: 'user-2',
      })
    ).toEqual({ ok: true });

    expect(
      validateOverrideRequest({
        tier: 'MEDIUM',
        reason: `  ${twenty}  `,
        approverAccountId: 'user-1',
        assigneeAccountId: 'user-2',
      })
    ).toEqual({ ok: true });
  });
});

describe('buildOverrideRecord', () => {
  it('trims the reason and copies scoreAtApproval and tierAtApproval', () => {
    const record = buildOverrideRecord({
      issueKey: 'CP-1',
      reason: '  Verified with on-call lead before release.  ',
      approverAccountId: '712020:abc',
      approverName: 'Gaurav',
      score: 20,
      tier: 'HIGH',
      approvedAt: '2026-12-21T18:00:00.000Z',
    });

    expect(record).toEqual({
      issueKey: 'CP-1',
      reason: 'Verified with on-call lead before release.',
      approverAccountId: '712020:abc',
      approverName: 'Gaurav',
      approvedAt: '2026-12-21T18:00:00.000Z',
      scoreAtApproval: 20,
      tierAtApproval: 'HIGH',
    });
  });
});

describe('appendOverrideHistory', () => {
  it('keeps at most 50 entries and drops the oldest', () => {
    let history: OverrideRecord[] = [];
    for (let i = 0; i < 55; i += 1) {
      history = appendOverrideHistory(
        history,
        buildOverrideRecord({
          issueKey: 'CP-1',
          reason: `Approval record number ${i} with enough detail.`,
          approverAccountId: 'user-1',
          approverName: 'Reviewer',
          score: 75,
          tier: 'MEDIUM',
          approvedAt: `2026-12-21T18:00:${String(i).padStart(2, '0')}Z`,
        }),
        MAX_OVERRIDE_HISTORY
      );
    }

    expect(history).toHaveLength(50);
    expect(history[0].reason).toContain('number 5 ');
    expect(history[49].reason).toContain('number 54 ');
  });
});

describe('isOverrideStale', () => {
  it('returns true only when current tier differs from tierAtApproval', () => {
    const record = buildOverrideRecord({
      issueKey: 'CP-1',
      reason: VALID_REASON,
      approverAccountId: 'user-1',
      approverName: 'Reviewer',
      score: 75,
      tier: 'MEDIUM',
      approvedAt: '2026-12-21T18:00:00.000Z',
    });

    expect(isOverrideStale(record, 'MEDIUM')).toBe(false);
    expect(isOverrideStale(record, 'HIGH')).toBe(true);
    expect(isOverrideStale(record, 'LOW')).toBe(true);
  });
});
