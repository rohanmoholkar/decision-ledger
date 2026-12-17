/** Pure helpers for turning form text into rule structures and back. Unit-tested. */

export const splitList = (s: string): string[] =>
  s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter((x) => x !== '');

export const splitLines = (s: string): string[] =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter((x) => x !== '');

/** "ie11 = internet explorer 11, msie 11" per line -> { ie11: [...] }. Lines without "=" are ignored. */
export function parseAliases(s: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const line of splitLines(s)) {
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const term = line.slice(0, eq).trim();
    const alts = splitList(line.slice(eq + 1));
    if (term !== '' && alts.length > 0) out[term] = [...(out[term] ?? []), ...alts];
  }
  return out;
}

export const formatAliases = (a: Record<string, string[]>): string =>
  Object.entries(a)
    .map(([k, v]) => `${k} = ${v.join(', ')}`)
    .join('\n');

/** Calendar date in the viewer's local time zone (UI Kit code runs in the browser). */
export const formatDate = (iso: string | number | null, timeZone?: string): string => {
  if (iso === null) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone });
};

export const RESULT_LABEL: Record<string, { text: string; appearance: 'removed' | 'moved' | 'success' }> = {
  POSSIBLE_CONFLICT: { text: 'Possible conflict', appearance: 'removed' },
  REVIEW_REQUIRED: { text: 'Review suggested', appearance: 'moved' },
  NO_CONFLICT: { text: 'No conflict', appearance: 'success' },
};

export const STATUS_LABEL: Record<
  string,
  { text: string; appearance: 'default' | 'success' | 'moved' | 'removed' | 'inprogress' | 'new' }
> = {
  draft: { text: 'Draft', appearance: 'new' },
  approved: { text: 'Approved', appearance: 'success' },
  superseded: { text: 'Superseded', appearance: 'default' },
  revoked: { text: 'Revoked', appearance: 'removed' },
  open: { text: 'Open', appearance: 'moved' },
  acknowledged: { text: 'Acknowledged', appearance: 'inprogress' },
  overridden: { text: 'Overridden', appearance: 'default' },
  false_positive: { text: 'False positive', appearance: 'default' },
};
