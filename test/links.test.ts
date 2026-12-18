import { describe, expect, it } from 'vitest';
import { confluencePageIdFromLink } from '../src/domain/links';

describe('confluencePageIdFromLink', () => {
  it.each([
    ['https://acme.atlassian.net/wiki/spaces/~123/pages/3473409/Mobile+checkout', '3473409'],
    ['https://acme.atlassian.net/wiki/spaces/ENG/pages/42', '42'],
    ['https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=987', '987'],
    ['/wiki/spaces/ENG/pages/55/Title', '55'],
    ['  https://acme.atlassian.net/wiki/spaces/ENG/pages/7/x  ', '7'],
  ])('accepts %s', (link, id) => {
    expect(confluencePageIdFromLink(link)).toBe(id);
  });

  it.each([
    undefined,
    '',
    'not a link',
    'http://acme.atlassian.net/wiki/spaces/ENG/pages/1/x',
    'https://evil.example.com/wiki/spaces/ENG/pages/1/x',
    'https://acme.atlassian.net.evil.com/wiki/spaces/ENG/pages/1/x',
    'https://acme.atlassian.net/jira/browse/ENG-1',
    'https://acme.atlassian.net/wiki/spaces/ENG/overview',
    'https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=12abc',
    'javascript:alert(1)',
    `https://acme.atlassian.net/wiki/pages/${'1'.repeat(30)}`,
  ])('rejects %s', (link) => {
    expect(confluencePageIdFromLink(link)).toBeUndefined();
  });
});
