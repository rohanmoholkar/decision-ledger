/**
 * Personal data reporting (Atlassian user privacy guide). Decision Ledger stores Atlassian account ids only
 * (creator, approver, deciders, resolvers, audit actors); names are looked up live and never stored.
 * Weekly: report every stored account id with the earliest time we stored it. For any account Atlassian
 * reports as closed, erase the id everywhere. "updated" needs no action because we cache no profile data.
 */
import { z } from 'zod';
import type { Store } from '../storage/store';

export const ERASED_ACCOUNT = 'erased-account';
const ACCOUNT_RE = /^[A-Za-z0-9:-]{1,128}$/;
export const MAX_REPORTED_ACCOUNTS = 5000;
/** The report-accounts endpoint takes at most 90 accounts per request. */
export const REPORT_BATCH = 90;

export const isReportable = (id: string): boolean =>
  ACCOUNT_RE.test(id) && id !== 'unknown' && id !== ERASED_ACCOUNT;

export interface ReportEntry {
  accountId: string;
  updatedAt: string;
}
/** Reports one batch (at most REPORT_BATCH accounts). The answer is validated before anything is erased. */
export type Reporter = (accounts: ReportEntry[]) => Promise<unknown>;

export type PrivacyStore = Pick<Store, 'listStoredAccounts' | 'eraseAccount'>;

export interface PrivacyCycleResult {
  reported: number;
  closed: number;
  rowsErased: number;
  failedBatches: number;
  /** Distinct failure descriptions, free of account ids. */
  failures: string[];
}

const updatesSchema = z.array(z.object({ accountId: z.string(), status: z.string() }).loose());
const errorBodySchema = z
  .object({ errorType: z.string().optional(), errorMessage: z.string().optional() })
  .loose();

/** Replaces anything that looks like an Atlassian account id, so failure logs carry no personal data. */
const redact = (s: string): string =>
  s.replace(/\b[A-Za-z0-9]+:[A-Za-z0-9-]{6,}|\b[0-9a-f]{24}\b/g, '<account>').slice(0, 160);

/**
 * Describes a failed report call. On any answer other than 200 or 204, @forge/api rejects with the raw
 * Response rather than an Error; left unhandled, that ends the function with no log line at all.
 */
export async function describeReportFailure(e: unknown): Promise<{ status?: number; text: string }> {
  if (e instanceof Error) return { text: redact(`${e.name}: ${e.message}`) };
  // A Response keeps status and json() on its prototype; `in` sees them, a schema parse would not.
  if (typeof e !== 'object' || e === null || !('status' in e) || typeof e.status !== 'number')
    return { text: 'unknown failure' };
  const status = e.status;
  let detail = '';
  try {
    if ('json' in e && typeof e.json === 'function') {
      const body = errorBodySchema.safeParse(await (e.json as () => Promise<unknown>).call(e));
      if (body.success) detail = [body.data.errorType, body.data.errorMessage].filter(Boolean).join(': ');
    }
  } catch {
    // No readable body: the status alone is enough.
  }
  return { status, text: redact(`HTTP ${String(status)}${detail ? ` ${detail}` : ''}`) };
}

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

/**
 * One request per batch, one after another, so a failed batch never costs the others their erasures.
 * Stops at the first 429: the API asks apps to back off, and the next weekly run reports everything again.
 */
export async function runPrivacyCycle(store: PrivacyStore, report: Reporter): Promise<PrivacyCycleResult> {
  const entries = buildReport(await store.listStoredAccounts(MAX_REPORTED_ACCOUNTS));
  const result: PrivacyCycleResult = {
    reported: 0,
    closed: 0,
    rowsErased: 0,
    failedBatches: 0,
    failures: [],
  };
  const fail = (text: string) => {
    result.failedBatches += 1;
    if (!result.failures.includes(text)) result.failures.push(text);
  };
  for (let i = 0; i < entries.length; i += REPORT_BATCH) {
    const batch = entries.slice(i, i + REPORT_BATCH);
    let answer: unknown;
    try {
      answer = await report(batch);
    } catch (e) {
      const failure = await describeReportFailure(e);
      fail(failure.text);
      if (failure.status === 429) break;
      continue;
    }
    const updates = updatesSchema.safeParse(answer);
    if (!updates.success) {
      fail('unexpected response');
      continue;
    }
    result.reported += batch.length;
    // Only act on ids in this batch, so a malformed response can never erase anything else.
    const ids = new Set(batch.map((b) => b.accountId));
    for (const u of updates.data) {
      if (u.status !== 'closed' || !ids.has(u.accountId)) continue;
      result.closed += 1;
      result.rowsErased += await store.eraseAccount(u.accountId, ERASED_ACCOUNT);
    }
  }
  return result;
}
