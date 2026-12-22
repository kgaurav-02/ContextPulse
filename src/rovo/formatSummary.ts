import type { RiskReason, RiskTier } from '../services/riskEngine';

export interface ReadinessSummaryInput {
  issueKey: string;
  score: number;
  tier: RiskTier;
  reasons: RiskReason[];
  partial: string[];
  checkedAt: string;
}

export interface AdfTextNode {
  type: 'text';
  text: string;
}

export interface AdfParagraphNode {
  type: 'paragraph';
  content: AdfTextNode[];
}

export interface AdfDoc {
  type: 'doc';
  version: 1;
  content: AdfParagraphNode[];
}

export function formatVerdict(tier: RiskTier): 'Safe to ship' | 'Ship with caution' | 'Hold release' {
  switch (tier) {
    case 'LOW':
      return 'Safe to ship';
    case 'MEDIUM':
      return 'Ship with caution';
    case 'HIGH':
      return 'Hold release';
  }
}

function formatPoints(points: number): string {
  if (points < 0) return `\u2212${Math.abs(points)}`;
  if (points > 0) return `+${points}`;
  return '0';
}

export function buildReadinessText({
  issueKey,
  score,
  tier,
  reasons,
  partial,
  checkedAt,
}: ReadinessSummaryInput): string {
  const verdict = formatVerdict(tier);
  const lines: string[] = [
    `Release Readiness: ${issueKey}`,
    `Verdict: ${verdict} (${tier})`,
    `Score: ${score} / 100`,
    `Checked at: ${checkedAt}`,
  ];

  if (reasons.length === 0) {
    lines.push('Reasons: None');
  } else {
    lines.push('Reasons:');
    for (const reason of reasons) {
      const sourceSuffix = reason.source ? ` (${reason.source})` : '';
      lines.push(`- ${formatPoints(reason.points)} ${reason.message}${sourceSuffix}`);
    }
  }

  if (partial.length > 0) {
    lines.push(`Partial data: ${partial.join('; ')}`);
  }

  return lines.join('\n');
}

export function buildCommentBody(text: string): AdfDoc {
  const nonEmptyLines = text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);

  const paragraphs: AdfParagraphNode[] =
    nonEmptyLines.length > 0
      ? nonEmptyLines.map((line) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: line }],
        }))
      : [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Release Readiness summary unavailable.' }],
          },
        ];

  return {
    type: 'doc',
    version: 1,
    content: paragraphs,
  };
}
