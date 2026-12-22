import api, { route } from '@forge/api';
import type { SourceLink } from '../riskEngine';

export const SITE_BASE = 'https://02kgaurav.atlassian.net';

export class ContextHttpError extends Error {
  readonly source: 'jira' | 'confluence' | 'jsm';
  readonly status: number;
  readonly endpoint: string;

  constructor(source: 'jira' | 'confluence' | 'jsm', status: number, endpoint: string, message?: string) {
    super(message ?? `${source} request failed with HTTP ${status} (${endpoint})`);
    this.name = 'ContextHttpError';
    this.source = source;
    this.status = status;
    this.endpoint = endpoint;
  }
}

export interface JiraChangelogItem {
  field?: string;
  toString?: string | null;
}

export interface JiraChangelogHistory {
  created?: string;
  items?: JiraChangelogItem[];
}

export interface JiraChangelog {
  histories?: JiraChangelogHistory[];
}

export interface JiraStatus {
  name?: string;
  statusCategory?: {
    key?: string;
    name?: string;
  };
}

export interface JiraIssueLink {
  type?: {
    name?: string;
    inward?: string;
    outward?: string;
  };
  inwardIssue?: {
    key?: string;
    fields?: {
      status?: JiraStatus;
    };
  };
}

export const SERVICE_LABEL_PREFIX = 'service:';

export interface JiraIssueResponse {
  key?: string;
  fields?: {
    status?: JiraStatus;
    labels?: string[];
    issuelinks?: JiraIssueLink[];
  };
  changelog?: JiraChangelog;
}

export interface JiraRemoteLink {
  globalId?: string;
  application?: {
    type?: string;
    name?: string;
  };
  relationship?: string;
  object?: {
    url?: string;
    title?: string;
  };
}

export interface ConfluencePageRef {
  pageId: string | null;
  url: string | null;
}

export interface JiraIssueContext {
  key: string;
  url: string;
  status: string;
  service: string | null;
  inProgressAt: string | null;
  blockers: SourceLink[];
  confluencePageId: string | null;
  confluenceLinkUrl: string | null;
  remoteLinksError: string | null;
}

export function extractServiceFromLabels(labels: string[] | undefined): string | null {
  if (!Array.isArray(labels) || labels.length === 0) {
    return null;
  }

  const prefixLower = SERVICE_LABEL_PREFIX.toLowerCase();
  for (const raw of labels) {
    if (typeof raw !== 'string') {
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed.toLowerCase().startsWith(prefixLower)) {
      const name = trimmed.slice(SERVICE_LABEL_PREFIX.length).trim().toLowerCase();
      if (name.length > 0) {
        return name;
      }
    }
  }

  return null;
}

function normalizeBase(siteBase: string): string {
  return siteBase.replace(/\/+$/, '');
}

export function extractInProgressAt(changelog?: JiraChangelog): string | null {
  const histories = changelog?.histories;
  if (!Array.isArray(histories) || histories.length === 0) {
    return null;
  }

  const ordered = [...histories].sort((a, b) => {
    const tA = a.created ? Date.parse(a.created) : Number.POSITIVE_INFINITY;
    const tB = b.created ? Date.parse(b.created) : Number.POSITIVE_INFINITY;
    return tA - tB;
  });

  for (const history of ordered) {
    if (!history.created || !Array.isArray(history.items)) {
      continue;
    }
    const movedToInProgress = history.items.some(
      (item) =>
        item.field?.toLowerCase() === 'status' &&
        typeof item.toString === 'string' &&
        item.toString.trim().toLowerCase() === 'in progress'
    );
    if (movedToInProgress) {
      return history.created;
    }
  }

  return null;
}

export function isStatusDone(status?: JiraStatus): boolean {
  const categoryKey = status?.statusCategory?.key?.toLowerCase();
  if (categoryKey) {
    return categoryKey === 'done';
  }
  const categoryName = status?.statusCategory?.name?.toLowerCase();
  if (categoryName) {
    return categoryName === 'done';
  }
  return status?.name?.toLowerCase() === 'done';
}

export function extractUnresolvedBlockers(
  issuelinks?: JiraIssueLink[],
  siteBase: string = SITE_BASE
): SourceLink[] {
  if (!Array.isArray(issuelinks) || issuelinks.length === 0) {
    return [];
  }

  const base = normalizeBase(siteBase);
  const blockers: SourceLink[] = [];
  const seen = new Set<string>();

  for (const link of issuelinks) {
    const inwardIssue = link.inwardIssue;
    const key = inwardIssue?.key;
    if (!inwardIssue || !key) {
      continue;
    }

    const inwardLabel = link.type?.inward?.toLowerCase() ?? '';
    const typeName = link.type?.name?.toLowerCase() ?? '';
    const isBlockerLink = inwardLabel.includes('blocked by') || typeName === 'blocks';
    if (!isBlockerLink) {
      continue;
    }

    if (isStatusDone(inwardIssue.fields?.status)) {
      continue;
    }

    if (!seen.has(key)) {
      seen.add(key);
      blockers.push({ key, url: `${base}/browse/${key}` });
    }
  }

  return blockers;
}

function isConfluenceRemoteLink(link: JiraRemoteLink): boolean {
  const appType = link.application?.type;
  const relationship = link.relationship;
  const url = link.object?.url;

  return (
    appType === 'com.atlassian.confluence' ||
    relationship === 'Wiki Page' ||
    (typeof url === 'string' && url.includes('/wiki/'))
  );
}

export function extractConfluencePageId(link: JiraRemoteLink): string | null {
  if (!isConfluenceRemoteLink(link)) {
    return null;
  }

  const url = typeof link.object?.url === 'string' ? link.object.url : '';
  const globalId = typeof link.globalId === 'string' ? link.globalId : '';

  const spacePageMatch = url.match(/\/pages\/(\d+)/);
  if (spacePageMatch?.[1]) {
    return spacePageMatch[1];
  }

  const queryMatch = url.match(/[?&]pageId=(\d+)/);
  if (queryMatch?.[1]) {
    return queryMatch[1];
  }

  const wikiPagesMatch = url.match(/\/wiki\/pages\/(\d+)/);
  if (wikiPagesMatch?.[1]) {
    return wikiPagesMatch[1];
  }

  const globalIdMatch = globalId.match(/pageId=(\d+)/);
  if (globalIdMatch?.[1]) {
    return globalIdMatch[1];
  }

  return null;
}

export function extractConfluencePageRef(remoteLinks?: JiraRemoteLink[]): ConfluencePageRef {
  if (!Array.isArray(remoteLinks) || remoteLinks.length === 0) {
    return { pageId: null, url: null };
  }

  let fallbackUrl: string | null = null;

  for (const link of remoteLinks) {
    if (!isConfluenceRemoteLink(link)) {
      continue;
    }
    const url = typeof link.object?.url === 'string' ? link.object.url : null;
    const pageId = extractConfluencePageId(link);
    if (pageId) {
      return { pageId, url };
    }
    if (!fallbackUrl && url) {
      fallbackUrl = url;
    }
  }

  return { pageId: null, url: fallbackUrl };
}

export function mapJiraIssueToContext(
  issueKey: string,
  issueData: JiraIssueResponse,
  remoteLinks: JiraRemoteLink[],
  siteBase: string = SITE_BASE,
  remoteLinksError: string | null = null
): JiraIssueContext {
  const base = normalizeBase(siteBase);
  const key = issueData.key ?? issueKey;
  const status = issueData.fields?.status?.name ?? 'Unknown';
  const service = extractServiceFromLabels(issueData.fields?.labels);
  const confluenceRef = extractConfluencePageRef(remoteLinks);

  return {
    key,
    url: `${base}/browse/${key}`,
    status,
    service,
    inProgressAt: extractInProgressAt(issueData.changelog),
    blockers: extractUnresolvedBlockers(issueData.fields?.issuelinks, base),
    confluencePageId: confluenceRef.pageId,
    confluenceLinkUrl: confluenceRef.url,
    remoteLinksError,
  };
}

export async function fetchJiraIssue(
  issueKey: string,
  siteBase: string = SITE_BASE
): Promise<JiraIssueContext> {
  const issueEndpoint = `/rest/api/3/issue/${issueKey}?fields=status,labels,issuelinks&expand=changelog`;
  const issueRes = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=status,labels,issuelinks&expand=changelog`,
    { headers: { Accept: 'application/json' } }
  );
  console.log(`[contextpulse] jira GET ${issueEndpoint} -> ${issueRes.status}`);

  if (!issueRes.ok) {
    throw new ContextHttpError('jira', issueRes.status, issueEndpoint);
  }

  const issueData = (await issueRes.json()) as JiraIssueResponse;

  const remoteLinkEndpoint = `/rest/api/3/issue/${issueKey}/remotelink`;
  let remoteLinks: JiraRemoteLink[] = [];
  let remoteLinksError: string | null = null;

  try {
    const remoteRes = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/remotelink`,
      { headers: { Accept: 'application/json' } }
    );
    console.log(`[contextpulse] jira GET ${remoteLinkEndpoint} -> ${remoteRes.status}`);

    if (!remoteRes.ok) {
      remoteLinksError = `${remoteRes.status}`;
    } else {
      const payload = await remoteRes.json();
      if (Array.isArray(payload)) {
        remoteLinks = payload as JiraRemoteLink[];
      }
      console.log(`[contextpulse] remotelink count=${remoteLinks.length}`);
      remoteLinks.forEach((link, i) => {
        console.log(
          `[contextpulse] remotelink[${i}] application=${link.application?.type ?? 'undefined'} relationship=${link.relationship ?? 'undefined'} url=${link.object?.url ?? 'undefined'} globalId=${link.globalId ?? 'undefined'}`
        );
        console.log(
          `[contextpulse] remotelink[${i}] extractedPageId=${extractConfluencePageId(link)}`
        );
      });
    }
  } catch (err) {
    console.log(`[contextpulse] jira GET ${remoteLinkEndpoint} -> error`, err);
    remoteLinksError = 'error';
  }

  return mapJiraIssueToContext(issueKey, issueData, remoteLinks, siteBase, remoteLinksError);
}
