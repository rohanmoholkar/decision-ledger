import { beforeEach, describe, expect, it, vi } from 'vitest';
import { approveDecision, createDraft } from '../src/services/decisions';
import { resolveFlag } from '../src/services/resolve';
import { evaluateAndRecord } from '../src/services/evaluation';
import {
  buildReport,
  describeReportFailure,
  ERASED_ACCOUNT,
  isReportable,
  REPORT_BATCH,
  runPrivacyCycle,
  type PrivacyStore,
  type ReportEntry,
} from '../src/services/privacy';
import { MemoryStore, testDeps } from './memoryStore';
import type { Deps } from '../src/services/deps';

const ALICE = '712020:alice-0001';
const BOB = '5be24ba3f91c106033269289';
const CAROL = 'carol-3';

let store: MemoryStore;
let deps: Deps;

beforeEach(async () => {
  store = new MemoryStore();
  deps = testDeps();
  const d = await createDraft(
    store,
    deps,
    {
      title: 'PayGate only',
      statement: 'All card payments go through PayGate.',
      rationale: 'One PCI scope.',
      scope: { jiraProjects: ['PLAT'], labels: [], components: [], confluenceSpaces: [] },
      rules: { contradictionPhrases: ['stripe sdk'], aliases: {}, subjectTerms: [] },
      deciders: [ALICE, BOB],
    },
    ALICE,
  );
  await approveDecision(store, deps, d.id, 0, BOB);
  await evaluateAndRecord(store, deps, {
    type: 'jira_issue',
    id: '1',
    key: 'PLAT-1',
    projectKey: 'PLAT',
    summary: 'Call the stripe sdk',
    text: 'Call the stripe sdk',
    labels: [],
    components: [],
  });
  await resolveFlag(
    store,
    deps,
    {
      itemType: 'jira_issue',
      itemId: '1',
      decisionId: d.id,
      action: 'override',
      reason: 'Contract needs it',
      proposeSupersedingDecision: false,
    },
    BOB,
  );
});

describe('buildReport', () => {
  it('reports each valid id once with its earliest storage time, and never reports placeholders', () => {
    expect(
      buildReport([
        { accountId: 'a', since: 200 },
        { accountId: 'a', since: 100 },
        { accountId: 'unknown', since: 1 },
        { accountId: ERASED_ACCOUNT, since: 1 },
        { accountId: 'bad id with spaces', since: 1 },
        { accountId: 'b', since: Number.NaN },
      ]),
    ).toEqual([{ accountId: 'a', updatedAt: new Date(100).toISOString() }]);
    expect(isReportable('712020:5fb4febc-facf')).toBe(true);
  });
});

describe('runPrivacyCycle', () => {
  it('reports every stored account id (creator, approver, deciders, resolvers)', async () => {
    let sent: ReportEntry[] = [];
    const r = await runPrivacyCycle(store, (accounts) => {
      sent = accounts;
      return Promise.resolve([]);
    });
    expect(sent.map((a) => a.accountId).sort()).toEqual([ALICE, BOB].sort());
    expect(r).toEqual({ reported: 2, closed: 0, rowsErased: 0, failedBatches: 0, failures: [] });
  });

  it('erases a closed account everywhere and leaves others intact', async () => {
    const r = await runPrivacyCycle(store, () =>
      Promise.resolve([
        { accountId: BOB, status: 'closed' as const },
        { accountId: ALICE, status: 'updated' as const },
        { accountId: CAROL, status: 'closed' as const }, // never reported by us: ignored
      ]),
    );
    expect(r.closed).toBe(1);
    expect(r.rowsErased).toBeGreaterThan(0);
    const dump = JSON.stringify({ d: [...store.decisions.values()], r: store.resolutions, a: store.audit });
    expect(dump).not.toContain(BOB);
    expect(dump).toContain(ALICE);
    const [d] = [...store.decisions.values()];
    expect(d?.approvedBy).toBe(ERASED_ACCOUNT);
    expect(d?.deciders).toEqual([ALICE]);
    expect(store.resolutions[0]?.actorAccountId).toBe(ERASED_ACCOUNT);
  });

  it('does nothing and calls nobody when no personal data is stored', async () => {
    let called = false;
    const r = await runPrivacyCycle(new MemoryStore(), () => {
      called = true;
      return Promise.resolve([]);
    });
    expect(called).toBe(false);
    expect(r).toEqual({ reported: 0, closed: 0, rowsErased: 0, failedBatches: 0, failures: [] });
  });
});

/** A store holding n accounts, recording every erasure. */
function manyAccounts(n: number): PrivacyStore & { erased: string[] } {
  const erased: string[] = [];
  return {
    erased,
    listStoredAccounts: () =>
      Promise.resolve(
        Array.from({ length: n }, (_, i) => ({ accountId: `acc-${String(i)}`, since: 1000 + i })),
      ),
    eraseAccount: (id: string) => {
      erased.push(id);
      return Promise.resolve(1);
    },
  };
}

const apiError = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
/** @forge/api rejects with the raw Response, not an Error, on any answer but 200 or 204: reproduce exactly that. */
// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
const rejectWith = (res: Response): Promise<never> => Promise.reject(res);

describe('runPrivacyCycle: failures', () => {
  it('reports in batches of 90, one at a time, and a failed batch never costs the others their erasures', async () => {
    const s = manyAccounts(200);
    const sizes: number[] = [];
    const r = await runPrivacyCycle(s, (batch) => {
      sizes.push(batch.length);
      if (sizes.length === 2)
        return rejectWith(apiError(500, { errorType: 'INTERNAL', errorMessage: 'boom' }));
      return Promise.resolve([{ accountId: batch[0]?.accountId ?? '', status: 'closed' }]);
    });
    expect(REPORT_BATCH).toBe(90);
    expect(sizes).toEqual([90, 90, 20]);
    expect(s.erased).toEqual(['acc-0', 'acc-180']);
    expect(r).toEqual({
      reported: 110,
      closed: 2,
      rowsErased: 2,
      failedBatches: 1,
      failures: ['HTTP 500 INTERNAL: boom'],
    });
  });

  it('stops at the first 429, as the API asks', async () => {
    let calls = 0;
    const r = await runPrivacyCycle(manyAccounts(200), () => {
      calls += 1;
      return rejectWith(apiError(429, {}));
    });
    expect(calls).toBe(1);
    expect(r).toMatchObject({ reported: 0, failedBatches: 1, failures: ['HTTP 429'] });
  });

  it('erases nothing when the answer is malformed', async () => {
    const s = manyAccounts(3);
    const r = await runPrivacyCycle(s, () => Promise.resolve({ accounts: 'acc-0' }));
    expect(s.erased).toEqual([]);
    expect(r).toMatchObject({ reported: 0, closed: 0, failedBatches: 1, failures: ['unexpected response'] });
  });

  it('describes a rejected Response by status and error type, with account ids redacted', async () => {
    const res = apiError(403, {
      errorType: 'FORBIDDEN',
      errorMessage: 'no access for 557058:f58131cb-b67d-43c7',
    });
    expect(await describeReportFailure(res)).toEqual({
      status: 403,
      text: 'HTTP 403 FORBIDDEN: no access for <account>',
    });
    expect(await describeReportFailure(new Response('not json', { status: 503 }))).toEqual({
      status: 503,
      text: 'HTTP 503',
    });
    expect((await describeReportFailure(new TypeError('5be24ba3f91c106033269289 broke'))).text).toBe(
      'TypeError: <account> broke',
    );
    expect(await describeReportFailure('nope')).toEqual({ text: 'unknown failure' });
  });
});

describe('weekly privacy handler', () => {
  it('never throws, and logs failures without personal data', async () => {
    vi.resetModules();
    vi.doMock('../src/storage/sqlStore', () => ({ SqlStore: vi.fn() }));
    vi.doMock('@forge/api', () => ({ privacy: { reportPersonalData: vi.fn() } }));
    const { makeReportPersonalData } = await import('../src/handlers/privacy');
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await makeReportPersonalData(manyAccounts(2), () => Promise.resolve(undefined))();
      expect(error).toHaveBeenLastCalledWith(
        'privacy report: 0 accounts reported, 0 closed, 0 rows erased; 1 batch(es) failed: unexpected response',
      );
      const broken = { ...manyAccounts(1), listStoredAccounts: () => rejectWith(apiError(500, {})) };
      await expect(makeReportPersonalData(broken, () => Promise.resolve([]))()).resolves.toBeUndefined();
      expect(error).toHaveBeenLastCalledWith('privacy report failed', 'unknown error');
      await makeReportPersonalData(manyAccounts(2), () => Promise.resolve([]))();
      expect(info).toHaveBeenLastCalledWith('privacy report: 2 accounts reported, 0 closed, 0 rows erased');
    } finally {
      info.mockRestore();
      error.mockRestore();
      vi.doUnmock('../src/storage/sqlStore');
      vi.doUnmock('@forge/api');
    }
  });
});
