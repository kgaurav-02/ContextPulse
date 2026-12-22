export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH';

export interface SourceLink {
  key: string;
  url: string;
}

export interface Incident extends SourceLink {
  priority: 'P1' | 'P2';
  status: 'open' | 'resolved';
}

export interface ContextBundle {
  issue: SourceLink & {
    status: string;
    inProgressAt: string | null; // ISO timestamp of first transition to In Progress
  };
  spec: (SourceLink & { title: string; lastUpdated: string }) | null;
  blockers: SourceLink[];   // unresolved blockers only
  incidents: Incident[];    // JSM incidents matched to this service
  partial: string[];        // failed sources, e.g. "confluence: 429"
}

export interface RiskReason {
  points: number;   // signed deduction; 0 for informational reasons
  message: string;
  source?: string;  // URL of the evidence
}

export interface RiskResult {
  score: number;    // 0-100
  tier: RiskTier;
  reasons: RiskReason[];
  partial: string[];
}

export const WEIGHTS = {
  incidentPerOpen: 20,
  incidentCap: 40,
  blockerPerUnresolved: 10,
  blockerCap: 30,
  specUpdatedAfterStart: 10,
  specMissing: 5,
} as const;

export const TIER_THRESHOLDS = { low: 80, medium: 50 } as const;

export function tierFor(score: number): RiskTier {
  if (score >= TIER_THRESHOLDS.low) return 'LOW';
  if (score >= TIER_THRESHOLDS.medium) return 'MEDIUM';
  return 'HIGH';
}

export function scoreShipConfidence(bundle: ContextBundle): RiskResult {
  const reasons: RiskReason[] = [];

  // 1. Open P1/P2 incidents
  const openIncidents = bundle.incidents.filter(i => i.status === 'open');
  if (openIncidents.length > 0) {
    const raw = openIncidents.length * WEIGHTS.incidentPerOpen;
    for (const inc of openIncidents) {
      reasons.push({
        points: -WEIGHTS.incidentPerOpen,
        message: `Open ${inc.priority} JSM incident ${inc.key} linked to this service`,
        source: inc.url,
      });
    }
    if (raw > WEIGHTS.incidentCap) {
      reasons.push({
        points: raw - WEIGHTS.incidentCap,
        message: `Incident deduction capped at ${WEIGHTS.incidentCap}`,
      });
    }
  }

  // 2. Unresolved blockers
  if (bundle.blockers.length > 0) {
    const raw = bundle.blockers.length * WEIGHTS.blockerPerUnresolved;
    for (const b of bundle.blockers) {
      reasons.push({
        points: -WEIGHTS.blockerPerUnresolved,
        message: `Unresolved blocker ${b.key}`,
        source: b.url,
      });
    }
    if (raw > WEIGHTS.blockerCap) {
      reasons.push({
        points: raw - WEIGHTS.blockerCap,
        message: `Blocker deduction capped at ${WEIGHTS.blockerCap}`,
      });
    }
  }

  // 3. Spec freshness
  if (bundle.spec === null) {
    reasons.push({
      points: -WEIGHTS.specMissing,
      message: 'No linked Confluence spec found',
    });
  } else if (bundle.issue.inProgressAt === null) {
    reasons.push({
      points: 0,
      message: 'Development start unknown, spec freshness not checked',
      source: bundle.spec.url,
    });
  } else if (Date.parse(bundle.spec.lastUpdated) > Date.parse(bundle.issue.inProgressAt)) {
    reasons.push({
      points: -WEIGHTS.specUpdatedAfterStart,
      message: `Spec "${bundle.spec.title}" was updated after development started`,
      source: bundle.spec.url,
    });
  }

  const total = reasons.reduce((sum, r) => sum + r.points, 0);
  const score = Math.max(0, Math.min(100, 100 + total));

  return { score, tier: tierFor(score), reasons, partial: bundle.partial };
}
