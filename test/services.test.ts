import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryStore, testDeps } from './memoryStore';
import { evaluateAndRecord } from '../src/services/evaluation';
import {
  approveDecision,
  captureFromJiraComment,
  proposeDraft,
  ROVO_NOTE,
  createDraft,
  editDecision,
  revokeDecision,
} from '../src/services/decisions';
import { resolveFlag } from '../src/services/resolve';
import { UserError, type Deps } from '../src/services/deps';
import type { WorkItem } from '../src/domain/types';
import type { DecisionEdit } from '../src/domain/schemas';

const ALICE = 'alice-1';
const BOB = 'bob-2';

const issue = (text: string, over: Partial<WorkItem> = {}): WorkItem => ({
  type: 'jira_issue',
  id: '10001',
  key: 'PORT-1',
  projectKey: 'PORT',
  summary: 'Checkout',
  text,
  labels: [],
  components: [],
  ...over,
});

const edit = (over: Partial<DecisionEdit> = {}): DecisionEdit => ({
  title: 'No IE11',
  statement: 'We will not support IE11 in the portal.',
  rationale: 'Under 0.3% of sessions.',
  scope: { jiraProjects: ['PORT'], labels: [], components: [], confluenceSpaces: [] },
  rules: {
    contradictionPhrases: ['support ie11'],
    aliases: { ie11: ['internet explorer 11'] },
    subjectTerms: ['ie11'],
  },
  deciders: [ALICE],
  ...over,
});

let store: MemoryStore;
let deps: Deps;

async function approvedDecision(over: Partial<DecisionEdit> = {}) {
  const d = await createDraft(store, deps, edit(over), ALICE);
  return approveDecision(store, deps, d.id, d.revision, ALICE);
}

beforeEach(() => {
  store = new MemoryStore();
  deps = testDeps();
});

describe('drafts are inert', () => {
  it('a draft never produces flags', async () => {
    await createDraft(store, deps, edit(), ALICE);
    const s = await evaluateAndRecord(store, deps, issue('please support IE11'));
    expect(s.evaluated).toBe(0);
    expect(store.flags.size).toBe(0);
  });
});

describe('idempotent evaluation', () => {
  it('creates exactly one evaluation and one flag for duplicate event deliveries', async () => {
    await approvedDecision();
    const item = issue('please support IE11');
    const first = await evaluateAndRecord(store, deps, item);
    const second = await evaluateAndRecord(store, deps, item);
    const third = await evaluateAndRecord(store, deps, { ...item });
    expect(first.flagsChanged).toBe(1);
    expect(second.duplicates).toBe(1);
    expect(third.duplicates).toBe(1);
    expect(store.evaluations.size).toBe(1);
    expect(store.flags.size).toBe(1);
  });

  it('treats non-evaluated field changes (status, assignee) as duplicates', async () => {
    await approvedDecision();
    await evaluateAndRecord(store, deps, issue('support IE11'));
    const withStatus: WorkItem & { status: string } = { ...issue('support IE11'), status: 'Done' };
    const s = await evaluateAndRecord(store, deps, withStatus);
    expect(s.duplicates).toBe(1);
  });

  it('re-evaluates when the text changes and clears the flag when the conflict is gone', async () => {
    const d = await approvedDecision();
    await evaluateAndRecord(store, deps, issue('support IE11'));
    await evaluateAndRecord(store, deps, issue('use evergreen browsers only'));
    expect((await store.getFlag('jira_issue', '10001', d.id))?.status).toBe('cleared');
    expect(store.evaluations.size).toBe(2);
  });

  it('re-evaluates after the decision is edited (new revision)', async () => {
    const d = await approvedDecision();
    await evaluateAndRecord(store, deps, issue('support IE11'));
    const edited = await editDecision(
      store,
      deps,
      { ...edit(), id: d.id, expectedRevision: d.revision },
      ALICE,
    );
    expect(edited.revision).toBe(d.revision + 1);
    const s = await evaluateAndRecord(store, deps, issue('support IE11'));
    expect(s.duplicates).toBe(0);
    expect(store.evaluations.size).toBe(2);
  });

  it('survives a concurrent flag write by re-reading once', async () => {
    const d = await approvedDecision();
    let raced = false;
    store.beforePutFlag = () => {
      if (raced) return;
      raced = true;
      // A concurrent handler inserts the same open flag first.
      store.flags.set(`jira_issue|10001|${d.id}`, {
        itemType: 'jira_issue',
        itemId: '10001',
        itemKey: 'PORT-1',
        decisionId: d.id,
        status: 'open',
        result: 'POSSIBLE_CONFLICT',
        decisionRev: d.revision,
        contentHash: 'other',
        lastEvalKey: 'x',
        updatedAt: 1,
      });
    };
    await evaluateAndRecord(store, deps, issue('support IE11'));
    expect(store.flags.size).toBe(1);
    expect((await store.getFlag('jira_issue', '10001', d.id))?.status).toBe('open');
  });

  it('only evaluates in-scope projects', async () => {
    await approvedDecision();
    const s = await evaluateAndRecord(store, deps, issue('support IE11', { projectKey: 'OPS', id: '2' }));
    expect(s.evaluated).toBe(0);
  });
});

describe('capture from Jira comments', () => {
  const src = {
    issueId: '10001',
    issueKey: 'PORT-1',
    projectKey: 'PORT',
    commentId: '555',
    text: 'Decision: All payments go through PayGate.\nWhy: PCI scope.\nAvoid: stripe sdk, direct card capture\nLabels: payments, bad label',
    authorAccountId: BOB,
  };

  it('creates drafts scoped to the issue project, with a link and minimal excerpt', async () => {
    const ids = await captureFromJiraComment(store, deps, src);
    expect(ids).toHaveLength(1);
    const d = await store.getDecision(ids[0] as string);
    expect(d?.status).toBe('draft');
    expect(d?.scope.jiraProjects).toEqual(['PORT']);
    expect(d?.rules.contradictionPhrases).toEqual(['stripe sdk', 'direct card capture']);
    expect(d?.sourceUrl).toBe('/browse/PORT-1?focusedCommentId=555');
    expect(d?.sourceExcerpt).toBe('Decision: All payments go through PayGate.\nWhy: PCI scope.');
  });

  it('drops invalid scope values instead of failing', async () => {
    const [id] = await captureFromJiraComment(store, deps, src);
    expect((await store.getDecision(id as string))?.scope.labels).toEqual([]);
  });

  it('is idempotent for re-delivered comment events', async () => {
    await captureFromJiraComment(store, deps, src);
    expect(await captureFromJiraComment(store, deps, src)).toEqual([]);
    expect(store.decisions.size).toBe(1);
  });
});

describe('approval lifecycle', () => {
  it('approves a draft once; a stale second approval conflicts', async () => {
    const d = await createDraft(store, deps, edit(), ALICE);
    await approveDecision(store, deps, d.id, d.revision, ALICE);
    await expect(approveDecision(store, deps, d.id, d.revision, BOB)).rejects.toBeInstanceOf(UserError);
  });

  it('refuses approval with empty scope or no rules', async () => {
    const a = await createDraft(
      store,
      deps,
      edit({ scope: { jiraProjects: [], labels: [], components: [], confluenceSpaces: [] } }),
      ALICE,
    );
    await expect(approveDecision(store, deps, a.id, 0, ALICE)).rejects.toThrow(/project/);
    const b = await createDraft(
      store,
      deps,
      edit({ rules: { contradictionPhrases: [], aliases: {}, subjectTerms: [] } }),
      ALICE,
    );
    await expect(approveDecision(store, deps, b.id, 0, ALICE)).rejects.toThrow(/phrase/);
  });

  it('rejects edits based on a stale revision', async () => {
    const d = await approvedDecision();
    await expect(
      editDecision(store, deps, { ...edit(), id: d.id, expectedRevision: 0 }, ALICE),
    ).rejects.toThrow(/changed/);
  });

  it('approving a superseding draft supersedes the old decision', async () => {
    const old = await approvedDecision();
    const next = await createDraft(
      store,
      deps,
      edit({ supersedesId: old.id, title: 'IE11 for bank only' }),
      ALICE,
    );
    await approveDecision(store, deps, next.id, 0, ALICE);
    expect((await store.getDecision(old.id))?.status).toBe('superseded');
    // superseded decisions no longer flag
    const s = await evaluateAndRecord(store, deps, issue('support IE11'));
    expect(s.evaluated).toBe(1);
    expect(Object.keys(s.results)).toEqual([next.id]);
  });

  it('revoked decisions stop flagging', async () => {
    const d = await approvedDecision();
    await revokeDecision(store, deps, d.id, d.revision, 'No longer relevant', ALICE);
    expect((await evaluateAndRecord(store, deps, issue('support IE11'))).evaluated).toBe(0);
  });

  it('writes an audit trail', async () => {
    const d = await approvedDecision();
    await revokeDecision(store, deps, d.id, d.revision, 'done', BOB);
    expect(store.audit.map((a) => a.action)).toEqual(['create', 'approve', 'revoke']);
    expect(store.audit.at(-1)?.actorAccountId).toBe(BOB);
  });
});

describe('resolving flags', () => {
  const base = {
    itemType: 'jira_issue' as const,
    itemId: '10001',
    reason: '',
    proposeSupersedingDecision: false,
  };

  it('records who resolved what and when', async () => {
    const d = await approvedDecision();
    await evaluateAndRecord(store, deps, issue('support IE11'));
    const r = await resolveFlag(store, deps, { ...base, decisionId: d.id, action: 'acknowledge' }, BOB);
    expect(r.status).toBe('acknowledged');
    expect(store.resolutions[0]).toMatchObject({
      action: 'acknowledge',
      actorAccountId: BOB,
      decisionRev: d.revision,
    });
  });

  it('override can propose a superseding draft (which is inert until approved)', async () => {
    const d = await approvedDecision();
    await evaluateAndRecord(store, deps, issue('support IE11'));
    const r = await resolveFlag(
      store,
      deps,
      {
        ...base,
        decisionId: d.id,
        action: 'override',
        reason: 'Bank contract requires it',
        proposeSupersedingDecision: true,
      },
      BOB,
    );
    expect(r.newDecisionId).not.toBeNull();
    const draft = await store.getDecision(r.newDecisionId as string);
    expect(draft).toMatchObject({ status: 'draft', supersedesId: d.id, revision: 0 });
    expect((await store.getDecision(d.id))?.status).toBe('approved');
  });

  it('a false positive stays quiet on later edits until the rules change', async () => {
    const d = await approvedDecision();
    await evaluateAndRecord(store, deps, issue('support IE11'));
    await resolveFlag(store, deps, { ...base, decisionId: d.id, action: 'false_positive' }, BOB);
    await evaluateAndRecord(store, deps, issue('support IE11 (edited)'));
    expect((await store.getFlag('jira_issue', '10001', d.id))?.status).toBe('false_positive');
  });

  it('rejects resolving a flag that does not exist or is already final', async () => {
    const d = await approvedDecision();
    await expect(
      resolveFlag(store, deps, { ...base, decisionId: d.id, action: 'acknowledge' }, BOB),
    ).rejects.toThrow(/No flag/);
    await evaluateAndRecord(store, deps, issue('support IE11'));
    await resolveFlag(store, deps, { ...base, decisionId: d.id, action: 'false_positive' }, BOB);
    await expect(
      resolveFlag(store, deps, { ...base, decisionId: d.id, action: 'override', reason: 'xxxxx' }, BOB),
    ).rejects.toThrow(/can't/);
  });
});

describe('Rovo proposals', () => {
  const base = {
    title: 'PayGate only',
    statement: 'All card payments go through PayGate.',
    rationale: 'One PCI scope.',
    projectKeys: ['PORT'],
    avoidPhrases: ['stripe sdk'],
    actor: ALICE,
  };

  it('saves an inert draft with a link built from the page id, and flags nothing', async () => {
    const { decision, duplicate } = await proposeDraft(store, deps, {
      ...base,
      source: { kind: 'confluence_page', contentId: '98765' },
    });
    expect(duplicate).toBe(false);
    expect(decision.status).toBe('draft');
    expect(decision.sourceType).toBe('confluence_page');
    expect(decision.sourceUrl).toBe('/wiki/pages/viewpage.action?pageId=98765');
    expect(decision.sourceExcerpt).toContain(ROVO_NOTE);
    expect(decision.deciders).toEqual([]);
    expect(decision.createdBy).toBe(ALICE);
    expect(await store.listApproved()).toHaveLength(0);
    const r = await evaluateAndRecord(store, deps, issue('we will call the stripe sdk'));
    expect(r.flagsChanged).toBe(0);
  });

  it('is idempotent per page and statement (whitespace and case do not matter)', async () => {
    const src = { kind: 'confluence_page' as const, contentId: '1' };
    const a = await proposeDraft(store, deps, { ...base, source: src });
    const b = await proposeDraft(store, deps, {
      ...base,
      statement: '  all card payments   go through PAYGATE. ',
      source: src,
    });
    expect(b.duplicate).toBe(true);
    expect(b.decision.id).toBe(a.decision.id);
    const other = await proposeDraft(store, deps, {
      ...base,
      source: { kind: 'confluence_page', contentId: '2' },
    });
    expect(other.duplicate).toBe(false);
  });

  it('refuses a proposal with no project, and links Jira-context proposals to the issue', async () => {
    await expect(
      proposeDraft(store, deps, { ...base, projectKeys: [], source: { kind: 'chat' } }),
    ).rejects.toBeInstanceOf(UserError);
    const { decision } = await proposeDraft(store, deps, {
      ...base,
      source: { kind: 'jira_issue', issueKey: 'PORT-7' },
    });
    expect(decision.sourceType).toBe('manual');
    expect(decision.sourceUrl).toBe('/browse/PORT-7');
  });

  it('needs human approval with rules before it enforces anything', async () => {
    const { decision } = await proposeDraft(store, deps, { ...base, source: { kind: 'chat' } });
    await approveDecision(store, deps, decision.id, 0, BOB);
    const r = await evaluateAndRecord(store, deps, issue('we will call the stripe sdk'));
    expect(r.flagsChanged).toBe(1);
  });
});

describe('lifecycle guard rails', () => {
  const MISSING = '00000000-0000-4000-8000-00000000dead';
  const code = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'resolved';
    } catch (e) {
      return e instanceof UserError ? e.code : 'other';
    }
  };

  it('edit refuses missing ids, unknown decisions, stale revisions and final states', async () => {
    expect(await code(editDecision(store, deps, edit(), ALICE))).toBe('INVALID');
    expect(await code(editDecision(store, deps, edit({ id: MISSING, expectedRevision: 0 }), ALICE))).toBe(
      'NOT_FOUND',
    );
    const d = await approvedDecision();
    expect(await code(editDecision(store, deps, edit({ id: d.id, expectedRevision: 0 }), ALICE))).toBe(
      'CONFLICT',
    );
    await revokeDecision(store, deps, d.id, d.revision, 'No longer needed', ALICE);
    expect(
      await code(editDecision(store, deps, edit({ id: d.id, expectedRevision: d.revision + 1 }), ALICE)),
    ).toBe('CONFLICT');
  });

  it('edit of a draft keeps it a draft at the same revision; a lost race conflicts', async () => {
    const d = await createDraft(store, deps, edit(), ALICE);
    const e = await editDecision(store, deps, edit({ id: d.id, expectedRevision: 0, title: 'Renamed' }), BOB);
    expect(e).toMatchObject({ status: 'draft', revision: 0, title: 'Renamed' });
    const original = store.updateDecision.bind(store);
    store.updateDecision = () => Promise.resolve(false);
    expect(await code(editDecision(store, deps, edit({ id: d.id, expectedRevision: 0 }), BOB))).toBe(
      'CONFLICT',
    );
    expect(await code(approveDecision(store, deps, d.id, 0, BOB))).toBe('CONFLICT');
    expect(await code(revokeDecision(store, deps, d.id, 0, 'x', BOB))).toBe('CONFLICT');
    store.updateDecision = original;
  });

  it('approve and revoke refuse unknown decisions, wrong states and stale revisions', async () => {
    expect(await code(approveDecision(store, deps, MISSING, 0, ALICE))).toBe('NOT_FOUND');
    expect(await code(revokeDecision(store, deps, MISSING, 0, 'r', ALICE))).toBe('NOT_FOUND');
    const draft = await createDraft(store, deps, edit(), ALICE);
    expect(await code(approveDecision(store, deps, draft.id, 5, ALICE))).toBe('CONFLICT');
    expect(await code(revokeDecision(store, deps, draft.id, 5, 'r', ALICE))).toBe('CONFLICT');
    const revoked = await revokeDecision(store, deps, draft.id, 0, 'Dropped', ALICE);
    expect(revoked.status).toBe('revoked');
    expect(await code(revokeDecision(store, deps, draft.id, revoked.revision, 'again', ALICE))).toBe(
      'CONFLICT',
    );
    expect(await code(approveDecision(store, deps, draft.id, revoked.revision, ALICE))).toBe('CONFLICT');
  });

  it('a superseding approval only supersedes a still-approved decision', async () => {
    const old = await approvedDecision();
    await revokeDecision(store, deps, old.id, old.revision, 'Gone', ALICE);
    const next = await createDraft(store, deps, edit({ supersedesId: old.id }), ALICE);
    await approveDecision(store, deps, next.id, 0, BOB);
    expect((await store.getDecision(old.id))?.status).toBe('revoked');
  });

  it('a manual draft without a title gets one from the statement', async () => {
    const d = await createDraft(store, deps, edit({ title: '' }), ALICE);
    expect(d.title.length).toBeGreaterThan(0);
    expect(d.statement.startsWith(d.title.replace(/…$/, ''))).toBe(true);
  });
});
