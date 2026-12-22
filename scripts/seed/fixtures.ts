import type { ContextBundle } from '../../src/services/riskEngine';

const BASE = 'https://02kgaurav.atlassian.net';
const SPACE_KEY = '~7120209e1be2bfb86c47bfbe4d9f659c1bf6dc';
const SPEC_URL = `${BASE}/wiki/spaces/${SPACE_KEY}/overview`;

const issue = (key: string, inProgressAt: string | null) => ({
  key,
  url: `${BASE}/browse/${key}`,
  status: 'In Progress',
  inProgressAt,
});

export const FIXTURES: Record<'lowRisk' | 'mediumRisk' | 'highRisk', ContextBundle> = {
  lowRisk: {
    issue: issue('CP-3', '2026-06-01T09:00:00Z'),
    spec: { key: 'SPEC-1', url: SPEC_URL, title: 'Checkout RFC', lastUpdated: '2026-05-20T10:00:00Z' },
    blockers: [],
    incidents: [],
    partial: [],
  },
  mediumRisk: {
    issue: issue('CP-2', '2026-06-01T09:00:00Z'),
    spec: null,
    blockers: [],
    incidents: [{ key: 'SD-88', url: `${BASE}/browse/SD-88`, priority: 'P2', status: 'open' }],
    partial: [],
  },
  highRisk: {
    issue: issue('CP-1', '2026-06-01T09:00:00Z'),
    spec: { key: 'SPEC-2', url: SPEC_URL, title: 'Payments v2 spec', lastUpdated: '2026-06-10T16:00:00Z' },
    blockers: [
      { key: 'CP-290', url: `${BASE}/browse/CP-290` },
      { key: 'CP-291', url: `${BASE}/browse/CP-291` },
      { key: 'CP-292', url: `${BASE}/browse/CP-292` },
    ],
    incidents: [
      { key: 'SD-12', url: `${BASE}/browse/SD-12`, priority: 'P1', status: 'open' },
      { key: 'SD-19', url: `${BASE}/browse/SD-19`, priority: 'P1', status: 'open' },
    ],
    partial: [],
  },
};
