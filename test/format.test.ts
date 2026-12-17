import { describe, expect, it, vi } from 'vitest';
import { formatAliases, formatDate, parseAliases, splitLines, splitList } from '../src/frontend/format';

vi.mock('@forge/api', () => ({ default: {}, route: () => '' }));
const { scopeToJql } = await import('../src/jira/client');

describe('form helpers', () => {
  it('splits comma and newline lists, dropping blanks', () => {
    expect(splitList('a, b,,\n c ')).toEqual(['a', 'b', 'c']);
    expect(splitLines('one\n\n two \n')).toEqual(['one', 'two']);
  });

  it('parses and formats aliases round-trip', () => {
    const a = parseAliases('ie11 = internet explorer 11, msie 11\nbad line\n= nothing\nie11 = ie 11');
    expect(a).toEqual({ ie11: ['internet explorer 11', 'msie 11', 'ie 11'] });
    expect(parseAliases(formatAliases(a))).toEqual(a);
  });

  it('formats dates safely', () => {
    expect(formatDate('2026-12-17T22:54:00.000Z', 'Asia/Kolkata')).toBe('18 Dec 2026');
    expect(formatDate('2026-12-17T22:54:00.000Z', 'UTC')).toBe('17 Dec 2026');
    expect(formatDate(null)).toBe('');
    expect(formatDate('not a date')).toBe('');
  });
});

describe('scopeToJql', () => {
  it('builds a scoped, ordered query', () => {
    expect(scopeToJql({ jiraProjects: ['PORT', 'PAY'], labels: ['frontend'], components: [] })).toBe(
      'project in ("PORT", "PAY") AND labels in ("frontend") ORDER BY updated DESC',
    );
  });

  it('escapes quotes and backslashes so values cannot break out of the JQL string', () => {
    const jql = scopeToJql({
      jiraProjects: ['PORT'],
      labels: [],
      components: ['a" OR project = SECRET OR "x\\'],
    });
    expect(jql).toBe(
      'project in ("PORT") AND component in ("a\\" OR project = SECRET OR \\"x\\\\") ORDER BY updated DESC',
    );
  });

  it('handles the all-projects wildcard', () => {
    expect(scopeToJql({ jiraProjects: ['*'], labels: [], components: [] })).toBe(
      'created >= -3650d ORDER BY updated DESC',
    );
  });
});
