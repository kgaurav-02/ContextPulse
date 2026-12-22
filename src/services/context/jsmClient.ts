import api, { route } from '@forge/api';
import type { Incident } from '../riskEngine';
import { ContextHttpError, isStatusDone, SERVICE_LABEL_PREFIX, SITE_BASE, type JiraStatus } from './jiraClient';

// Service-to-incident matching rules (edit here to adapt to your JSM setup)
export const SERVICE_DESK_PROJECT_KEY: string | null = null;
export const SERVICE_DESK_PROJECT_TYPE = 'service_desk';
export const SERVICE_LABEL_KEY = SERVICE_LABEL_PREFIX;
export const INCIDENT_PRIORITIES = ['Highest', 'High'] as const;
export const PRIORITY_TO_LEVEL: Record<string, 'P1' | 'P2'> = {
  Highest: 'P1',
  High: 'P2',
};
export const EXCLUDED_STATUS_CATEGORY = 'Done';

export interface JsmSearchIssue {
  key?: string;
  fields?: {
    status?: JiraStatus;
    priority?: {
      name?: string;
    };
  };
}

export interface JsmSearchResponse {
  issues?: JsmSearchIssue[];
}

function normalizeBase(siteBase: string): string {
  return siteBase.replace(/\/+$/, '');
}

export function escapeJqlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildIncidentJql(service: string): string {
  const projectClause = SERVICE_DESK_PROJECT_KEY
    ? `project = "${escapeJqlString(SERVICE_DESK_PROJECT_KEY)}"`
    : `projectType = ${SERVICE_DESK_PROJECT_TYPE}`;
  const priorities = INCIDENT_PRIORITIES.map((p) => `"${escapeJqlString(p)}"`).join(', ');
  const serviceLabel = `${SERVICE_LABEL_KEY}${service}`;
  return [
    projectClause,
    `labels = "${escapeJqlString(serviceLabel)}"`,
    `priority in (${priorities})`,
    `statusCategory != "${escapeJqlString(EXCLUDED_STATUS_CATEGORY)}"`,
  ].join(' AND ');
}

export function mapJsmIssuesToIncidents(
  issues: JsmSearchIssue[] | undefined,
  siteBase: string = SITE_BASE
): Incident[] {
  if (!Array.isArray(issues) || issues.length === 0) {
    return [];
  }

  const base = normalizeBase(siteBase);
  const incidents: Incident[] = [];

  for (const issue of issues) {
    const key = issue.key;
    if (!key) {
      continue;
    }
    if (isStatusDone(issue.fields?.status)) {
      continue;
    }
    const priorityName = issue.fields?.priority?.name;
    const mappedPriority = priorityName ? PRIORITY_TO_LEVEL[priorityName] : undefined;
    if (!mappedPriority) {
      continue;
    }
    incidents.push({
      key,
      url: `${base}/browse/${key}`,
      priority: mappedPriority,
      status: 'open',
    });
  }

  return incidents;
}

export async function fetchOpenIncidents(
  service: string | null,
  siteBase: string = SITE_BASE
): Promise<Incident[]> {
  if (!service) {
    return [];
  }

  const endpoint = '/rest/api/3/search/jql';
  const jql = buildIncidentJql(service);
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jql,
      fields: ['status', 'priority', 'labels'],
      maxResults: 25,
    }),
  });
  console.log(`[contextpulse] jsm POST ${endpoint} -> ${res.status}`);

  if (!res.ok) {
    throw new ContextHttpError('jsm', res.status, endpoint);
  }

  const data = (await res.json()) as JsmSearchResponse;
  return mapJsmIssuesToIncidents(data.issues, siteBase);
}
