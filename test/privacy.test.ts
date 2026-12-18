import { beforeEach, describe, expect, it } from 'vitest';
import { approveDecision, createDraft } from '../src/services/decisions';
import { resolveFlag } from '../src/services/resolve';
import { evaluateAndRecord } from '../src/services/evaluation';
import {
  buildReport,
  ERASED_ACCOUNT,
  isReportable,
  runPrivacyCycle,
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
    expect(r).toEqual({ reported: 2, closed: 0, rowsErased: 0 });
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
    expect(r).toEqual({ reported: 0, closed: 0, rowsErased: 0 });
  });
});
