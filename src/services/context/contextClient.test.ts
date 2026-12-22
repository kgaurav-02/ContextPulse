import { describe, it, expect } from 'vitest';
import {
  extractConfluencePageId,
  extractConfluencePageRef,
  extractInProgressAt,
  extractServiceFromLabels,
  extractUnresolvedBlockers,
  mapJiraIssueToContext,
} from './jiraClient';
import { mapConfluencePage } from './confluenceClient';
import { buildIncidentJql, mapJsmIssuesToIncidents } from './jsmClient';

const TEST_BASE = 'https://example.atlassian.net';

describe('jiraClient mapping helpers', () => {
  it('picks the earliest transition to In Progress (case-insensitive)', () => {
    const result = extractInProgressAt({
      histories: [
        { created: '2026-06-05T12:00:00Z', items: [{ field: 'status', toString: 'In Progress' }] },
        { created: '2026-06-01T09:00:00Z', items: [{ field: 'status', toString: 'in progress' }] },
        { created: '2026-05-30T08:00:00Z', items: [{ field: 'assignee', toString: 'Alex' }] },
      ],
    });
    expect(result).toBe('2026-06-01T09:00:00Z');
  });

  it('returns null when no transition to In Progress exists', () => {
    const result = extractInProgressAt({
      histories: [
        { created: '2026-06-01T09:00:00Z', items: [{ field: 'status', toString: 'To Do' }] },
      ],
    });
    expect(result).toBeNull();
  });

  it('includes only unresolved blockers on inward "is blocked by" links', () => {
    const blockers = extractUnresolvedBlockers(
      [
        {
          type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
          inwardIssue: { key: 'CP-10', fields: { status: { name: 'Open', statusCategory: { key: 'new' } } } },
        },
        {
          type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
          inwardIssue: { key: 'CP-11', fields: { status: { name: 'Done', statusCategory: { key: 'done' } } } },
        },
        {
          type: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
          inwardIssue: { key: 'CP-12', fields: { status: { name: 'Open', statusCategory: { key: 'new' } } } },
        },
      ],
      TEST_BASE
    );
    expect(blockers).toEqual([{ key: 'CP-10', url: `${TEST_BASE}/browse/CP-10` }]);
  });

  it('extracts Confluence page ID from all supported remote link formats', () => {
    expect(
      extractConfluencePageId({
        object: { url: `${TEST_BASE}/wiki/spaces/CP/pages/720911/Payments+v2+spec` },
      })
    ).toBe('720911');

    expect(
      extractConfluencePageId({
        object: { url: `${TEST_BASE}/wiki/pages/viewpage.action?pageId=720911` },
      })
    ).toBe('720911');

    expect(
      extractConfluencePageId({
        object: { url: `${TEST_BASE}/wiki/pages/720911` },
      })
    ).toBe('720911');

    expect(
      extractConfluencePageId({
        application: { type: 'com.atlassian.confluence' },
        globalId: 'appId=e65233bf-62cc-35a1-a3a2-264737537147&pageId=720911',
      })
    ).toBe('720911');

    expect(
      extractConfluencePageId({
        application: { type: 'com.atlassian.jira' },
        relationship: 'relates to',
        object: { url: `${TEST_BASE}/browse/CP-2` },
      })
    ).toBeNull();

    expect(
      extractConfluencePageId({
        object: { url: 'https://example.com/docs/overview' },
      })
    ).toBeNull();

    expect(
      extractConfluencePageId({
        globalId: 'appId=e65233bf-62cc-35a1-a3a2-264737537147&pageId=720911',
        application: { type: 'com.atlassian.confluence' },
        relationship: 'Wiki Page',
        object: { url: 'https://02kgaurav.atlassian.net/wiki/pages/viewpage.action?pageId=720911' },
      })
    ).toBe('720911');
  });

  it('picks the first Confluence remote link that yields a page ID', () => {
    const ref = extractConfluencePageRef([
      {
        application: { type: 'com.atlassian.jira' },
        relationship: 'relates to',
        object: { url: `${TEST_BASE}/browse/CP-2` },
      },
      {
        application: { type: 'com.atlassian.confluence' },
        object: { url: `${TEST_BASE}/wiki/x/AbCdEf` },
      },
      {
        globalId: 'appId=e65233bf-62cc-35a1-a3a2-264737537147&pageId=720911',
        application: { type: 'com.atlassian.confluence' },
        relationship: 'Wiki Page',
        object: { url: 'https://02kgaurav.atlassian.net/wiki/pages/viewpage.action?pageId=720911' },
      },
    ]);
    expect(ref).toEqual({
      pageId: '720911',
      url: 'https://02kgaurav.atlassian.net/wiki/pages/viewpage.action?pageId=720911',
    });
  });

  it('extracts normalized service name from service: labels', () => {
    expect(extractServiceFromLabels(['service:payments'])).toBe('payments');
    expect(extractServiceFromLabels(['bug', 'Service:Payments'])).toBe('payments');
    expect(extractServiceFromLabels(['service:'])).toBeNull();
    expect(extractServiceFromLabels(['bug', 'urgent'])).toBeNull();
    expect(extractServiceFromLabels(undefined)).toBeNull();
    expect(extractServiceFromLabels(['service:payments', 'service:billing'])).toBe('payments');
  });

  it('maps Jira issue data into normalized context', () => {
    const context = mapJiraIssueToContext(
      'CP-9',
      {
        key: 'CP-9',
        fields: {
          status: { name: 'In Progress' },
          labels: ['service:payments', 'service:checkout'],
          issuelinks: [],
        },
        changelog: { histories: [] },
      },
      [],
      TEST_BASE
    );
    expect(context.service).toBe('payments');
    expect(context.url).toBe(`${TEST_BASE}/browse/CP-9`);
    expect(context.confluencePageId).toBeNull();
  });
});

describe('confluenceClient mapping helpers', () => {
  it('maps Confluence v2 page response using version.createdAt and webui link', () => {
    const spec = mapConfluencePage(
      {
        id: '555',
        title: 'Payments RFC',
        version: { createdAt: '2026-06-10T16:00:00Z', number: 3 },
        _links: { webui: '/spaces/CP/pages/555/Payments+RFC' },
      },
      '555',
      undefined,
      TEST_BASE
    );
    expect(spec).toEqual({
      key: '555',
      title: 'Payments RFC',
      lastUpdated: '2026-06-10T16:00:00Z',
      url: `${TEST_BASE}/wiki/spaces/CP/pages/555/Payments+RFC`,
    });
  });
});

describe('jsmClient mapping helpers', () => {
  it('builds JQL using service label, priority, and non-done status category', () => {
    const jql = buildIncidentJql('payments "core"');
    expect(jql).toContain('projectType = service_desk');
    expect(jql).toContain('labels = "service:payments \\"core\\""');
    expect(jql).toContain('priority in ("Highest", "High")');
    expect(jql).toContain('statusCategory != "Done"');
  });

  it('maps only open P1/P2 incidents', () => {
    const incidents = mapJsmIssuesToIncidents(
      [
        { key: 'SD-1', fields: { priority: { name: 'Highest' }, status: { statusCategory: { key: 'indeterminate' } } } },
        { key: 'SD-2', fields: { priority: { name: 'High' }, status: { statusCategory: { key: 'new' } } } },
        { key: 'SD-3', fields: { priority: { name: 'High' }, status: { statusCategory: { key: 'done' } } } },
        { key: 'SD-4', fields: { priority: { name: 'Medium' }, status: { statusCategory: { key: 'new' } } } },
      ],
      TEST_BASE
    );
    expect(incidents).toEqual([
      { key: 'SD-1', url: `${TEST_BASE}/browse/SD-1`, priority: 'P1', status: 'open' },
      { key: 'SD-2', url: `${TEST_BASE}/browse/SD-2`, priority: 'P2', status: 'open' },
    ]);
  });
});
