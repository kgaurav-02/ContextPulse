import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { scoreShipConfidence, type RiskResult } from './services/riskEngine';
import { gatherContext, SITE_BASE } from './services/context';
import {
  appendOverrideHistory,
  buildOverrideRecord,
  isOverrideStale,
  loadOverrideHistory,
  saveOverrideHistory,
  validateOverrideRequest,
  type OverrideRecord,
} from './services/overrides';
import { FIXTURES } from '../scripts/seed/fixtures';

export interface RiskSuccessResponse {
  issueKey: string;
  result: RiskResult;
  isMock: boolean;
  checkedAt: string;
  override: OverrideRecord | null;
  overrideStale: boolean;
}

export interface RiskErrorResponse {
  error: true;
  message: string;
  issueKey: string;
  checkedAt: string;
}

export type RiskResolverResponse = RiskSuccessResponse | RiskErrorResponse;

export interface ApproveOverrideResponse {
  ok: boolean;
  error?: string;
  record?: OverrideRecord;
}

// Toggle to true only for offline/dev fixture demos; live context is used when false.
const USE_FIXTURES = false;

const DEV_ISSUE_FIXTURES: Record<string, 'lowRisk' | 'mediumRisk' | 'highRisk'> = {
  'CP-1': 'highRisk',
  'CP-2': 'mediumRisk',
  'CP-3': 'lowRisk',
};

const resolver = new Resolver();

async function computeAssessment(
  normalizedKey: string,
  siteBase: string
): Promise<{ result: RiskResult; isMock: boolean }> {
  if (USE_FIXTURES) {
    const fixtureKey = DEV_ISSUE_FIXTURES[normalizedKey];
    const bundle = fixtureKey ? FIXTURES[fixtureKey] : FIXTURES.lowRisk;
    return {
      result: scoreShipConfidence(bundle),
      isMock: !fixtureKey,
    };
  }

  const bundle = await gatherContext(normalizedKey, siteBase);
  return {
    result: scoreShipConfidence(bundle),
    isMock: false,
  };
}

async function fetchIssueAssigneeAccountId(issueKey: string): Promise<string | null> {
  const endpoint = `/rest/api/3/issue/${issueKey}?fields=assignee`;
  const res = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=assignee`,
    { headers: { Accept: 'application/json' } }
  );
  console.log(`[contextpulse] jira GET ${endpoint} -> ${res.status}`);

  if (!res.ok) {
    throw new Error(`Unable to verify issue assignee (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { fields?: { assignee?: { accountId?: string | null } | null } };
  const accountId = data.fields?.assignee?.accountId;
  return typeof accountId === 'string' && accountId.length > 0 ? accountId : null;
}

async function lookupApproverName(accountId: string): Promise<string> {
  const fallback = accountId.slice(0, 8);
  try {
    const res = await api.asApp().requestJira(
      route`/rest/api/3/user?accountId=${accountId}`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) {
      console.log(`[contextpulse] user lookup failed: ${res.status}`);
      return fallback;
    }
    const data = (await res.json()) as { displayName?: string };
    const displayName = typeof data.displayName === 'string' ? data.displayName.trim() : '';
    if (displayName.length > 0) {
      console.log(`[contextpulse] jira GET /rest/api/3/user -> ${res.status}`);
      return displayName;
    }
    console.log(`[contextpulse] user lookup failed: empty displayName`);
    return fallback;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.log(`[contextpulse] user lookup failed: ${detail}`);
    return fallback;
  }
}

export async function getRiskAssessment(
  issueKey: string,
  siteBase: string = SITE_BASE
): Promise<RiskResolverResponse> {
  const checkedAt = new Date().toISOString();
  try {
    const normalizedKey = typeof issueKey === 'string' ? issueKey.trim().toUpperCase() : '';
    if (!normalizedKey) {
      return {
        error: true,
        message: 'Missing issue key.',
        issueKey: 'UNKNOWN',
        checkedAt,
      };
    }

    const [{ result, isMock }, history] = await Promise.all([
      computeAssessment(normalizedKey, siteBase),
      loadOverrideHistory(normalizedKey),
    ]);

    const latestOverride = history.length > 0 ? history[history.length - 1] : null;
    const overrideStale = latestOverride ? isOverrideStale(latestOverride, result.tier) : false;

    return {
      issueKey: normalizedKey,
      result,
      isMock,
      checkedAt,
      override: latestOverride,
      overrideStale,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error while scoring issue.';
    return {
      error: true,
      message,
      issueKey: typeof issueKey === 'string' ? issueKey : 'UNKNOWN',
      checkedAt,
    };
  }
}

resolver.define('getRiskAssessment', async (req): Promise<RiskResolverResponse> => {
  const issueKey = typeof req.payload?.issueKey === 'string' ? req.payload.issueKey : '';
  const contextSiteUrl =
    typeof req.context?.siteUrl === 'string' && req.context.siteUrl.length > 0
      ? req.context.siteUrl
      : SITE_BASE;
  return getRiskAssessment(issueKey, contextSiteUrl);
});

resolver.define('approveOverride', async (req): Promise<ApproveOverrideResponse> => {
  const rawKey = typeof req.payload?.issueKey === 'string' ? req.payload.issueKey : '';
  const normalizedKey = rawKey.trim().toUpperCase();
  const reason = typeof req.payload?.reason === 'string' ? req.payload.reason : '';
  const approverAccountId = typeof req.context?.accountId === 'string' ? req.context.accountId : '';
  const contextSiteUrl =
    typeof req.context?.siteUrl === 'string' && req.context.siteUrl.length > 0
      ? req.context.siteUrl
      : SITE_BASE;

  if (!normalizedKey) {
    const error = 'Missing issue key.';
    console.log(`[contextpulse] override rejected issue=UNKNOWN reason=${error}`);
    return { ok: false, error };
  }

  if (!approverAccountId) {
    const error = 'Unable to identify the approving user.';
    console.log(`[contextpulse] override rejected issue=${normalizedKey} reason=${error}`);
    return { ok: false, error };
  }

  try {
    const [{ result }, assigneeAccountId] = await Promise.all([
      computeAssessment(normalizedKey, contextSiteUrl),
      fetchIssueAssigneeAccountId(normalizedKey),
    ]);

    const validation = validateOverrideRequest({
      tier: result.tier,
      reason,
      approverAccountId,
      assigneeAccountId,
    });

    if ('error' in validation) {
      console.log(`[contextpulse] override rejected issue=${normalizedKey} reason=${validation.error}`);
      return { ok: false, error: validation.error };
    }

    const approverName = await lookupApproverName(approverAccountId);
    const record = buildOverrideRecord({
      issueKey: normalizedKey,
      reason,
      approverAccountId,
      approverName,
      score: result.score,
      tier: result.tier,
      approvedAt: new Date().toISOString(),
    });

    const history = await loadOverrideHistory(normalizedKey);
    const nextHistory = appendOverrideHistory(history, record);
    await saveOverrideHistory(normalizedKey, nextHistory);

    console.log(
      `[contextpulse] override approved issue=${normalizedKey} approver=${approverAccountId} tier=${result.tier}`
    );
    return { ok: true, record };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unexpected error while saving override.';
    console.log(`[contextpulse] override rejected issue=${normalizedKey} reason=${error}`);
    return { ok: false, error };
  }
});

export const handler = resolver.getDefinitions();
