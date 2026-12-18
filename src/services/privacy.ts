/**
 * Personal data reporting (Atlassian user privacy guide). Decision Ledger stores Atlassian account ids only
 * (creator, approver, deciders, resolvers, audit actors); names are looked up live and never stored.
 * Weekly: report every stored account id with the earliest time we stored it. For any account Atlassian
 * reports as closed, erase the id everywhere. "updated" needs no action because we cache no profile data.
 */
import type { Store } from '../storage/store';

export const ERASED_ACCOUNT = 'erased-account';
const ACCOUNT_RE = /^[A-Za-z0-9:-]{1,128}$/;
export const MAX_REPORTED_ACCOUNTS = 5000;

export const isReportable = (id: string): boolean =>
  ACCOUNT_RE.test(id) && id !== 'unknown' && id !== ERASED_ACCOUNT;

export interface ReportEntry {
  accountId: string;
  updatedAt: string;
}
export type Reporter = (
  accounts: ReportEntry[],
) => Promise<{ accountId: string; status: 'updated' | 'closed' }[]>;

/** De-duplicates, drops ids that must not be reported, and keeps the earliest storage time per account. */
export function buildReport(accounts: readonly { accountId: string; since: number }[]): ReportEntry[] {
  const earliest = new Map<string, number>();
  for (const a of accounts) {
    if (!isReportable(a.accountId) || !Number.isFinite(a.since)) continue;
    const cur = earliest.get(a.accountId);
    if (cur === undefined || a.since < cur) earliest.set(a.accountId, a.since);
  }
  return [...earliest.entries()]
    .sort((x, y) => x[1] - y[1])
    .map(([accountId, since]) => ({ accountId, updatedAt: new Date(since).toISOString() }));
}

export async function runPrivacyCycle(
  store: Store,
  report: Reporter,
): Promise<{ reported: number; closed: number; rowsErased: number }> {
  const entries = buildReport(await store.listStoredAccounts(MAX_REPORTED_ACCOUNTS));
  if (entries.length === 0) return { reported: 0, closed: 0, rowsErased: 0 };
  const reportedIds = new Set(entries.map((e) => e.accountId));
  const results = await report(entries);
  let closed = 0;
  let rowsErased = 0;
  for (const r of results) {
    // Only act on ids we actually reported, so a malformed response can never erase anything else.
    if (r.status !== 'closed' || !reportedIds.has(r.accountId)) continue;
    closed += 1;
    rowsErased += await store.eraseAccount(r.accountId, ERASED_ACCOUNT);
  }
  return { reported: entries.length, closed, rowsErased };
}
