import { describe, it, expect } from 'vitest';
import { buildCommentBody, buildReadinessText, formatVerdict } from './formatSummary';

describe('formatVerdict', () => {
  it('maps LOW, MEDIUM, and HIGH to the panel verdict strings', () => {
    expect(formatVerdict('LOW')).toBe('Safe to ship');
    expect(formatVerdict('MEDIUM')).toBe('Ship with caution');
    expect(formatVerdict('HIGH')).toBe('Hold release');
  });
});

describe('buildReadinessText', () => {
  it('includes score, verdict, each reason points, and each source URL', () => {
    const text = buildReadinessText({
      issueKey: 'CP-1',
      score: 70,
      tier: 'MEDIUM',
      reasons: [
        {
          points: -20,
          message: 'Open P1 JSM incident SD-12',
          source: 'https://02kgaurav.atlassian.net/browse/SD-12',
        },
        {
          points: -10,
          message: 'Spec was updated after development started',
          source: 'https://02kgaurav.atlassian.net/wiki/pages/viewpage.action?pageId=720911',
        },
      ],
      partial: [],
      checkedAt: '2026-12-22T00:00:00.000Z',
    });

    expect(text).toContain('Score: 70 / 100');
    expect(text).toContain('Ship with caution');
    expect(text).toContain('\u221220');
    expect(text).toContain('\u221210');
    expect(text).toContain('https://02kgaurav.atlassian.net/browse/SD-12');
    expect(text).toContain('https://02kgaurav.atlassian.net/wiki/pages/viewpage.action?pageId=720911');
  });

  it('includes partial-data note when partial is non-empty and omits it when empty', () => {
    const withPartial = buildReadinessText({
      issueKey: 'CP-2',
      score: 95,
      tier: 'LOW',
      reasons: [],
      partial: ['confluence: 403', 'jsm: 429'],
      checkedAt: '2026-12-22T00:00:00.000Z',
    });
    expect(withPartial).toContain('Partial data:');
    expect(withPartial).toContain('confluence: 403');
    expect(withPartial).toContain('jsm: 429');

    const withoutPartial = buildReadinessText({
      issueKey: 'CP-3',
      score: 100,
      tier: 'LOW',
      reasons: [],
      partial: [],
      checkedAt: '2026-12-22T00:00:00.000Z',
    });
    expect(withoutPartial).not.toContain('Partial data:');
  });
});

describe('buildCommentBody', () => {
  it('returns a valid ADF doc v1 with paragraph nodes', () => {
    const doc = buildCommentBody('Release Readiness: CP-1\nVerdict: Hold release (HIGH)');
    expect(doc.type).toBe('doc');
    expect(doc.version).toBe(1);
    expect(doc.content.length).toBe(2);
    expect(doc.content[0]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Release Readiness: CP-1' }],
    });
  });
});
