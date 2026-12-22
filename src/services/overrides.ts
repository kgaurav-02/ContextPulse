import kvs from '@forge/kvs';
import type { RiskTier } from './riskEngine';

export const MIN_REASON_LENGTH = 20;
export const MAX_OVERRIDE_HISTORY = 50;
export const OVERRIDE_KEY_PREFIX = 'override:';

export interface OverrideRecord {
  issueKey: string;
  reason: string;
  approverAccountId: string;
  approverName: string;
  approvedAt: string;
  scoreAtApproval: number;
  tierAtApproval: RiskTier;
}

export interface OverrideValidationInput {
  tier: RiskTier;
  reason: string;
  approverAccountId: string;
  assigneeAccountId: string | null;
}

export type OverrideValidationResult = { ok: true } | { ok: false; error: string };

export interface BuildOverrideRecordInput {
  issueKey: string;
  reason: string;
  approverAccountId: string;
  approverName: string;
  score: number;
  tier: RiskTier;
  approvedAt: string;
}

interface StoredOverrideValue {
  history?: OverrideRecord[];
}

export function validateOverrideRequest({
  tier,
  reason,
  approverAccountId,
  assigneeAccountId,
}: OverrideValidationInput): OverrideValidationResult {
  // Guardrail 1: Only MEDIUM or HIGH risk issues can be overridden.
  if (tier === 'LOW') {
    return {
      ok: false,
      error: 'Nothing to override: this issue is already Safe to ship.',
    };
  }

  // Guardrail 2: The assignee cannot approve their own issue.
  if (assigneeAccountId && approverAccountId && assigneeAccountId === approverAccountId) {
    return {
      ok: false,
      error: 'The assignee cannot approve their own issue. Ask another team member to review and approve.',
    };
  }

  // Guardrail 3: Trimmed reason must be at least 20 characters.
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < MIN_REASON_LENGTH) {
    return {
      ok: false,
      error: `Reason must be at least ${MIN_REASON_LENGTH} characters.`,
    };
  }

  return { ok: true };
}

export function buildOverrideRecord({
  issueKey,
  reason,
  approverAccountId,
  approverName,
  score,
  tier,
  approvedAt,
}: BuildOverrideRecordInput): OverrideRecord {
  return {
    issueKey,
    reason: reason.trim(),
    approverAccountId,
    approverName,
    approvedAt,
    scoreAtApproval: score,
    tierAtApproval: tier,
  };
}

export function appendOverrideHistory(
  history: OverrideRecord[],
  record: OverrideRecord,
  cap: number = MAX_OVERRIDE_HISTORY
): OverrideRecord[] {
  if (cap <= 0) {
    return [];
  }
  const next = [...history, record];
  if (next.length <= cap) {
    return next;
  }
  return next.slice(next.length - cap);
}

export function isOverrideStale(record: OverrideRecord, currentTier: RiskTier): boolean {
  return record.tierAtApproval !== currentTier;
}

export async function loadOverrideHistory(issueKey: string): Promise<OverrideRecord[]> {
  const key = `${OVERRIDE_KEY_PREFIX}${issueKey}`;
  try {
    const stored = await kvs.get<StoredOverrideValue>(key);
    if (stored && Array.isArray(stored.history)) {
      return stored.history;
    }
    return [];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`[contextpulse] override read failed: ${message}`);
    return [];
  }
}

export async function saveOverrideHistory(
  issueKey: string,
  history: OverrideRecord[]
): Promise<void> {
  const key = `${OVERRIDE_KEY_PREFIX}${issueKey}`;
  const bounded = history.length > MAX_OVERRIDE_HISTORY
    ? history.slice(history.length - MAX_OVERRIDE_HISTORY)
    : history;
  try {
    await kvs.set(key, { history: bounded });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`[contextpulse] override write failed: ${message}`);
    throw err;
  }
}
