import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { RiskReason, RiskResult, RiskTier } from '../services/riskEngine';
import type { OverrideRecord } from '../services/overrides';

interface RiskSuccessResponse {
  issueKey: string;
  result: RiskResult;
  isMock: boolean;
  checkedAt: string;
  override: OverrideRecord | null;
  overrideStale: boolean;
}

interface RiskErrorResponse {
  error: true;
  message: string;
  issueKey: string;
  checkedAt: string;
}

type RiskResolverResponse = RiskSuccessResponse | RiskErrorResponse;

interface ApproveOverrideResponse {
  ok: boolean;
  error?: string;
  record?: OverrideRecord;
}

const TIER_VERDICT: Record<RiskTier, { label: string; appearance: 'success' | 'moved' | 'removed' }> = {
  LOW: { label: 'Safe to ship', appearance: 'success' },
  MEDIUM: { label: 'Ship with caution', appearance: 'moved' },
  HIGH: { label: 'Hold release', appearance: 'removed' },
};

function unwrapInvokeResponse<T>(raw: T | { body: T }): T {
  if (raw && typeof raw === 'object' && 'body' in raw) {
    return (raw as { body: T }).body;
  }
  return raw as T;
}

function isErrorResponse(response: RiskResolverResponse): response is RiskErrorResponse {
  return 'error' in response && response.error === true;
}

function formatPoints(points: number): string {
  if (points < 0) return `\u2212${Math.abs(points)}`;
  if (points > 0) return `+${points}`;
  return '0';
}

function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleString();
}

const ReasonRow = ({ reason }: { reason: RiskReason }) => (
  <Inline space="space.100" alignBlock="start" shouldWrap={false}>
    <Text weight="semibold">{formatPoints(reason.points)}</Text>
    <Stack space="space.025">
      <Text>{reason.message}</Text>
      {reason.source ? (
        <Text size="small">
          <Link href={reason.source} openNewTab>
            View source
          </Link>
        </Text>
      ) : null}
    </Stack>
  </Inline>
);

const App = () => {
  const context = useProductContext();
  const issueKey = typeof context?.extension?.issue?.key === 'string'
    ? context.extension.issue.key
    : undefined;

  const [data, setData] = useState<RiskSuccessResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionOverridden, setSessionOverridden] = useState<boolean>(false);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadAssessment = useCallback(async (key: string) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const rawResponse = await invoke<RiskResolverResponse>('getRiskAssessment', { issueKey: key });
      const response = unwrapInvokeResponse<RiskResolverResponse>(rawResponse);
      if (isErrorResponse(response)) {
        setData(null);
        setErrorMessage(response.message);
      } else {
        setData(response);
      }
    } catch (err) {
      setData(null);
      setErrorMessage(err instanceof Error ? err.message : 'Unable to fetch risk assessment.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (issueKey) {
      setSessionOverridden(false);
      loadAssessment(issueKey);
    }
  }, [issueKey, loadAssessment]);

  const handleRefresh = () => {
    if (issueKey) {
      loadAssessment(issueKey);
    }
  };

  const openModal = () => {
    setSubmitError(null);
    setReason('');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (!submitting) {
      setIsModalOpen(false);
      setSubmitError(null);
    }
  };

  const handleApproveSubmit = async () => {
    if (!issueKey) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const rawResponse = await invoke<ApproveOverrideResponse>('approveOverride', {
        issueKey,
        reason,
      });
      const response = unwrapInvokeResponse<ApproveOverrideResponse>(rawResponse);
      if (!response.ok || !response.record) {
        setSubmitError(response.error ?? 'Could not approve override.');
      } else {
        const savedRecord = response.record;
        setData((prev) =>
          prev
            ? {
                ...prev,
                override: savedRecord,
                overrideStale: false,
              }
            : prev
        );
        setSessionOverridden(true);
        setIsModalOpen(false);
        setReason('');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit override.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!issueKey || (loading && !data && !errorMessage)) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Loading risk assessment" />
        <Text>Gathering context…</Text>
      </Inline>
    );
  }

  if (errorMessage) {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title="Could not evaluate ship confidence">
          <Text>{errorMessage}</Text>
        </SectionMessage>
        <Inline>
          <Button appearance="primary" onClick={handleRefresh} isDisabled={loading}>
            Refresh
          </Button>
        </Inline>
      </Stack>
    );
  }

  if (!data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Loading risk assessment" />
        <Text>Gathering context…</Text>
      </Inline>
    );
  }

  const verdict = TIER_VERDICT[data.result.tier];
  const canOverride =
    (data.result.tier === 'MEDIUM' || data.result.tier === 'HIGH') && !sessionOverridden;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Inline space="space.150" alignBlock="center" shouldWrap>
          <Lozenge appearance={verdict.appearance}>{verdict.label}</Lozenge>
          <Text weight="semibold">{`Score ${data.result.score} / 100`}</Text>
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {canOverride ? (
            <Button appearance="default" onClick={openModal} isDisabled={loading}>
              Override &amp; approve
            </Button>
          ) : null}
          <Button appearance="primary" onClick={handleRefresh} isDisabled={loading}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      <Text size="small" color="color.text.subtlest">
        {`Last checked: ${formatTimestamp(data.checkedAt)}`}
      </Text>

      {data.override ? (
        <Stack space="space.100">
          <Text size="small" color="color.text.subtle">
            {`Approved by ${data.override.approverName} on ${formatTimestamp(data.override.approvedAt)} · Reason: ${data.override.reason}`}
          </Text>
          {data.overrideStale ? (
            <SectionMessage appearance="warning" title="Approval review needed">
              <Text>
                {`Score changed since this approval (was ${data.override.tierAtApproval}, now ${data.result.tier}). Review before shipping.`}
              </Text>
            </SectionMessage>
          ) : null}
        </Stack>
      ) : null}

      {loading ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" label="Refreshing risk assessment" />
          <Text>Gathering context…</Text>
        </Inline>
      ) : null}

      {data.isMock ? (
        <Text size="small" color="color.text.subtle">
          Mock data: this issue is not mapped to a fixture.
        </Text>
      ) : null}

      {data.result.partial.length > 0 ? (
        <SectionMessage appearance="warning" title="Partial context data">
          <Stack space="space.050">
            {data.result.partial.map((entry, index) => (
              <Text key={`${entry}-${index}`}>{entry}</Text>
            ))}
          </Stack>
        </SectionMessage>
      ) : null}

      <Stack space="space.100">
        <Text weight="semibold">Reasons</Text>
        {data.result.reasons.length === 0 ? (
          <Text>None</Text>
        ) : (
          <Stack space="space.100">
            {data.result.reasons.map((reasonItem, index) => (
              <ReasonRow key={`${reasonItem.message}-${index}`} reason={reasonItem} />
            ))}
          </Stack>
        )}
      </Stack>

      <ModalTransition>
        {isModalOpen ? (
          <Modal onClose={closeModal} width="medium">
            <ModalHeader>
              <ModalTitle>Override &amp; approve release</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                {submitError ? (
                  <SectionMessage appearance="error" title="Override rejected">
                    <Text>{submitError}</Text>
                  </SectionMessage>
                ) : null}
                <TextArea
                  value={reason}
                  onChange={(event) => setReason(String(event?.target?.value ?? ''))}
                  placeholder="Explain why it is safe to ship despite the current risk signals…"
                  minimumRows={4}
                  isDisabled={submitting}
                />
                <Text size="small" color="color.text.subtlest">
                  {`${reason.trim().length} / 20 characters (at least 20 characters)`}
                </Text>
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={closeModal} isDisabled={submitting}>
                Cancel
              </Button>
              <Button appearance="warning" onClick={handleApproveSubmit} isDisabled={submitting}>
                {submitting ? 'Approving…' : 'Approve release'}
              </Button>
            </ModalFooter>
          </Modal>
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
