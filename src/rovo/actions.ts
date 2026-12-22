import api, { route } from '@forge/api';
import { gatherContext, SITE_BASE } from '../services/context';
import { scoreShipConfidence, type RiskReason, type RiskTier } from '../services/riskEngine';
import { buildCommentBody, buildReadinessText, formatVerdict } from './formatSummary';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/;

export interface RovoActionPayload {
  issueKey?: string;
}

export interface RovoActionContext {
  siteUrl?: string;
}

export type GetShipConfidenceResult =
  | {
      issueKey: string;
      score: number;
      tier: RiskTier;
      verdict: string;
      reasons: RiskReason[];
      partial: string[];
    }
  | {
      error: string;
    };

export type PostReadinessSummaryResult =
  | {
      posted: true;
      commentId?: string;
    }
  | {
      posted: false;
      error: string;
    };

function normalizeAndValidateIssueKey(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = raw.trim().toUpperCase();
  return ISSUE_KEY_PATTERN.test(normalized) ? normalized : null;
}

function resolveSiteBase(context?: RovoActionContext): string {
  return typeof context?.siteUrl === 'string' && context.siteUrl.length > 0
    ? context.siteUrl
    : SITE_BASE;
}

export async function getShipConfidenceAction(
  payload: RovoActionPayload = {},
  context?: RovoActionContext
): Promise<GetShipConfidenceResult> {
  try {
    const issueKey = normalizeAndValidateIssueKey(payload?.issueKey);
    if (!issueKey) {
      return {
        error: 'Invalid or missing issueKey. Expected format like CP-1.',
      };
    }

    const siteBase = resolveSiteBase(context);
    const bundle = await gatherContext(issueKey, siteBase);
    const result = scoreShipConfidence(bundle);

    return {
      issueKey,
      score: result.score,
      tier: result.tier,
      verdict: formatVerdict(result.tier),
      reasons: result.reasons,
      partial: result.partial,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error while evaluating ship confidence.';
    console.log(`[contextpulse] rovo get-ship-confidence failed: ${message}`);
    return { error: message };
  }
}

export async function postReadinessSummaryAction(
  payload: RovoActionPayload = {},
  context?: RovoActionContext
): Promise<PostReadinessSummaryResult> {
  const issueKey = normalizeAndValidateIssueKey(payload?.issueKey);
  if (!issueKey) {
    return {
      posted: false,
      error: 'Invalid or missing issueKey. Expected format like CP-1.',
    };
  }

  try {
    const siteBase = resolveSiteBase(context);
    const checkedAt = new Date().toISOString();
    const bundle = await gatherContext(issueKey, siteBase);
    const result = scoreShipConfidence(bundle);

    const text = buildReadinessText({
      issueKey,
      score: result.score,
      tier: result.tier,
      reasons: result.reasons,
      partial: result.partial,
      checkedAt,
    });
    const body = buildCommentBody(text);

    const res = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/comment`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body }),
      }
    );
    console.log(`[contextpulse] rovo post-summary issue=${issueKey} -> ${res.status}`);

    if (!res.ok) {
      return {
        posted: false,
        error: `Failed to post comment on ${issueKey} (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as { id?: string | number };
    return {
      posted: true,
      commentId: data.id !== undefined ? String(data.id) : undefined,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error while posting summary.';
    console.log(`[contextpulse] rovo post-summary issue=${issueKey} -> error: ${message}`);
    return { posted: false, error: message };
  }
}
