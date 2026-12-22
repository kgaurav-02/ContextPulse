import type { ContextBundle, Incident } from '../riskEngine';
import { ContextHttpError, fetchJiraIssue, SITE_BASE } from './jiraClient';
import { fetchConfluenceSpec } from './confluenceClient';
import { fetchOpenIncidents } from './jsmClient';

function formatSourceError(source: string, err: unknown): string {
  if (err instanceof ContextHttpError) {
    return `${source}: ${err.status}`;
  }
  const message = err instanceof Error ? err.message : 'unknown error';
  return `${source}: ${message}`;
}

export async function gatherContext(
  issueKey: string,
  siteBase: string = SITE_BASE
): Promise<ContextBundle> {
  const base = siteBase.replace(/\/+$/, '');
  const partial: string[] = [];

  let jiraIssue;
  try {
    jiraIssue = await fetchJiraIssue(issueKey, base);
  } catch (err) {
    console.log(`[contextpulse] gatherContext jira failed for ${issueKey}:`, err);
    partial.push(formatSourceError('jira', err));
    return {
      issue: {
        key: issueKey,
        url: `${base}/browse/${issueKey}`,
        status: 'Unknown',
        inProgressAt: null,
      },
      spec: null,
      blockers: [],
      incidents: [],
      partial,
    };
  }

  if (jiraIssue.remoteLinksError) {
    partial.push(`jira-remotelink: ${jiraIssue.remoteLinksError}`);
  }

  const specTask = (async (): Promise<ContextBundle['spec']> => {
    if (jiraIssue.confluencePageId) {
      console.log(`[contextpulse] spec candidate pageId=${jiraIssue.confluencePageId}`);
      try {
        const spec = await fetchConfluenceSpec(
          jiraIssue.confluencePageId,
          jiraIssue.confluenceLinkUrl ?? undefined,
          base
        );
        return {
          key: spec.key,
          url: spec.url,
          title: spec.title,
          lastUpdated: spec.lastUpdated,
        };
      } catch (err) {
        console.log(`[contextpulse] gatherContext confluence failed for page ${jiraIssue.confluencePageId}:`, err);
        partial.push(formatSourceError('confluence', err));
        return null;
      }
    }
    console.log('[contextpulse] spec skipped: no Confluence page ID in remote links');
    if (jiraIssue.confluenceLinkUrl) {
      partial.push('confluence: unsupported link format');
    }
    return null;
  })();

  const incidentsTask = (async (): Promise<Incident[]> => {
    if (!jiraIssue.service) {
      partial.push('no service label set (add label service:<name>)');
      return [];
    }
    try {
      return await fetchOpenIncidents(jiraIssue.service, base);
    } catch (err) {
      console.log(`[contextpulse] gatherContext jsm failed for service ${jiraIssue.service}:`, err);
      partial.push(formatSourceError('jsm', err));
      return [];
    }
  })();

  const [spec, incidents] = await Promise.all([specTask, incidentsTask]);

  return {
    issue: {
      key: jiraIssue.key,
      url: jiraIssue.url,
      status: jiraIssue.status,
      inProgressAt: jiraIssue.inProgressAt,
    },
    spec,
    blockers: jiraIssue.blockers,
    incidents,
    partial,
  };
}

export { SITE_BASE, ContextHttpError } from './jiraClient';
export { fetchJiraIssue } from './jiraClient';
export { fetchConfluenceSpec } from './confluenceClient';
export { fetchOpenIncidents } from './jsmClient';
