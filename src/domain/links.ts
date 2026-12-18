/**
 * Extract a Confluence page id from a link the user gave. Only the numeric id is kept; the stored link is
 * rebuilt as a same-site relative path, so an LLM- or user-supplied URL is never stored or rendered.
 */
const MAX_LINK = 2000;

export function confluencePageIdFromLink(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const link = raw.trim();
  if (link === '' || link.length > MAX_LINK) return undefined;
  let path: string;
  let query: URLSearchParams;
  try {
    const u = new URL(link, 'https://placeholder.atlassian.net');
    if (u.protocol !== 'https:') return undefined;
    if (!(u.hostname === 'atlassian.net' || u.hostname.endsWith('.atlassian.net'))) return undefined;
    path = u.pathname;
    query = u.searchParams;
  } catch {
    return undefined;
  }
  if (!path.startsWith('/wiki/')) return undefined;
  const fromPath = /\/pages\/(\d{1,20})(?:\/|$)/.exec(path)?.[1];
  const fromQuery = query.get('pageId') ?? undefined;
  const id = fromPath ?? fromQuery;
  return id !== undefined && /^\d{1,20}$/.test(id) ? id : undefined;
}
