/**
 * Rovo actions run the real handlers against an in-memory store. Jira permission and issue lookups are mocked
 * per test so we can prove the security properties: inputs are untrusted, visibility is checked as the
 * caller, nothing leaks from projects or issues the caller cannot see, and drafts are inert.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Decision, WorkItem } from '../src/domain/types';
import type { StoredFlag } from '../src/storage/store';
import { MemoryStore } from './memoryStore';

const shared: { store: unknown } = vi.hoisted(() => ({ store: undefined }));

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestJira: (path: string) =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve(
              path.includes('serverInfo')
                ? { baseUrl: 'https://acme.atlassian.net' }
                : { accountId: 'alice', displayName: 'Alice Approver' },
            ),
        }),
    }),
  },
  route: (s: TemplateStringsArray) => s.join(''),
}));
vi.mock('../src/storage/sqlStore', () => ({
  SqlStore: function SqlStore() {
    return shared.store;
  },
}));
vi.mock('../src/jira/permissions', () => ({ canBrowseProject: vi.fn() }));
vi.mock('../src/jira/client', () => ({ getIssue: vi.fn(), searchIssuesPage: vi.fn() }));

shared.store = new MemoryStore();
const store = shared.store as MemoryStore;
const { canBrowseProject } = await import('../src/jira/permissions');
const { getIssue, searchIssuesPage } = await import('../src/jira/client');
const actions = await import('../src/handlers/rovoActions');

const browse = vi.mocked(canBrowseProject);
const issueLookup = vi.mocked(getIssue);
const search = vi.mocked(searchIssuesPage);

let seq = 0;
function decision(over: Partial<Decision> = {}): Decision {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    revision: 1,
    title: 'All payments go through PayGate',
    statement: 'No product team calls Stripe directly.',
    rationale: 'One PCI scope.',
    status: 'approved',
    scope: { jiraProjects: ['PLAT'], labels: [], components: [], confluenceSpaces: [] },
    rules: { contradictionPhrases: ['stripe sdk'], aliases: {}, subjectTerms: ['stripe'] },
    deciders: ['alice'],
    sourceType: 'manual',
    sourceRef: `ref-${String(seq)}`,
    sourceUrl: '',
    sourceExcerpt: '',
    supersedesId: null,
    createdBy: 'alice',
    approvedBy: 'alice',
    approvedAt: '2026-12-17T10:00:00.000Z',
    updatedAt: '2026-12-17T10:00:00.000Z',
    ...over,
  };
}

const flag = (d: Decision, key: string, over: Partial<StoredFlag> = {}): StoredFlag => ({
  itemType: 'jira_issue',
  itemId: key.replace(/\D/g, ''),
  itemKey: key,
  decisionId: d.id,
  status: 'open',
  result: 'POSSIBLE_CONFLICT',
  decisionRev: 1,
  contentHash: 'h',
  lastEvalKey: `eval-${key}`,
  updatedAt: 1,
  ...over,
});

const item = (key: string, summary = 'Call Stripe SDK'): WorkItem => ({
  type: 'jira_issue',
  id: key.replace(/\D/g, ''),
  key,
  projectKey: key.split('-')[0] ?? '',
  summary,
  text: summary,
  labels: [],
  components: [],
});

async function seed(...ds: Decision[]) {
  for (const d of ds) await store.insertDecision(d);
}

beforeEach(() => {
  store.decisions.clear();
  store.flags.clear();
  store.evaluations.clear();
  store.audit = [];
  browse.mockReset().mockImplementation((k: string) => Promise.resolve(k === 'PLAT'));
  issueLookup.mockReset().mockResolvedValue(undefined);
  search.mockReset().mockResolvedValue({ items: [], nextPageToken: undefined });
});

describe('search-decisions and explain-decision', () => {
  it('only returns approved decisions in projects the caller can browse', async () => {
    const visible = decision();
    const hidden = decision({
      title: 'Secret payroll vendor',
      scope: { ...visible.scope, jiraProjects: ['HR'] },
    });
    const draft = decision({ status: 'draft', title: 'Draft about stripe' });
    await seed(visible, hidden, draft);

    const r = await actions.searchDecisions({ query: 'stripe payroll vendor' });
    expect(r.count).toBe(1);
    expect(JSON.stringify(r)).not.toContain('Secret payroll');
    expect(JSON.stringify(r)).not.toContain('Draft about');
  });

  it('does not explain a decision the caller cannot see, even by exact id', async () => {
    const hidden = decision({
      scope: { jiraProjects: ['HR'], labels: [], components: [], confluenceSpaces: [] },
    });
    await seed(hidden);
    expect(await actions.explainDecision({ decision: hidden.id })).toEqual({
      found: false,
      message: 'No approved decision you can see matches that.',
    });
  });

  it('resolves names as the caller and never returns account ids', async () => {
    await seed(decision());
    const r = (await actions.explainDecision({ decision: 'PayGate' })) as {
      decision: Record<string, unknown>;
    };
    expect(r.decision.deciders).toEqual(['Alice Approver']);
    expect(r.decision.approvedBy).toBe('Alice Approver');
    expect(JSON.stringify(r)).not.toContain('"alice"');
  });

  it('returns absolute source links built from the site URL Jira reports', async () => {
    await seed(decision({ sourceUrl: '/browse/PLAT-1?focusedCommentId=84900' }));
    const r = (await actions.explainDecision({ decision: 'PayGate' })) as {
      decision: Record<string, unknown>;
    };
    expect(r.decision.sourceLink).toBe('https://acme.atlassian.net/browse/PLAT-1?focusedCommentId=84900');
  });

  it('keeps the relative link when the site URL is unknown, and null when there is none', () => {
    expect(actions.absoluteLink('/wiki/pages/viewpage.action?pageId=1', undefined)).toBe(
      '/wiki/pages/viewpage.action?pageId=1',
    );
    expect(actions.absoluteLink('', 'https://acme.atlassian.net')).toBeNull();
  });

  it('rejects malformed input instead of guessing', async () => {
    expect(await actions.explainDecision({ decision: '' })).toMatchObject({ error: 'Invalid input' });
    expect(await actions.explainDecision({})).toMatchObject({ error: 'Invalid input' });
  });
});

describe('check-text-against-decisions', () => {
  it('reports a plain-language conflict and stores nothing', async () => {
    await seed(decision());
    const r = (await actions.checkText({ text: 'Integrate the Stripe SDK in checkout' })) as {
      findings: { result: string; matched: { phrase: string }[] }[];
      method: string;
    };
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]?.result).toBe('Possible conflict');
    expect(r.findings[0]?.matched[0]?.phrase).toBe('stripe sdk');
    expect(r.method).toContain('misses paraphrases');
    expect(store.evaluations.size).toBe(0);
    expect(store.flags.size).toBe(0);
  });

  it('ignores decisions outside the named project', async () => {
    await seed(decision());
    const r = (await actions.checkText({ text: 'stripe sdk', projectKey: 'MOB' })) as {
      checkedDecisions: number;
    };
    expect(r.checkedDecisions).toBe(0);
  });
});

describe('decisions-affecting-issue', () => {
  it('refuses an issue the caller cannot open', async () => {
    expect(await actions.decisionsAffectingIssue({ issueKey: 'HR-1' })).toEqual({
      error: "You don't have access to HR-1, or it doesn't exist.",
    });
  });

  it('asks for an issue key without inventing one', async () => {
    expect(await actions.decisionsAffectingIssue({})).toEqual({
      error: 'Tell me which issue (for example PROJ-123).',
    });
  });

  it('lists flags on the issue and its children in plain language', async () => {
    const d = decision();
    await seed(d);
    await store.putFlag(flag(d, 'PLAT-1'), undefined);
    issueLookup.mockResolvedValue(item('PLAT-1'));
    const r = (await actions.decisionsAffectingIssue({ issueKey: 'plat-1' })) as {
      flags: { status: string; result: string }[];
    };
    expect(r.flags).toEqual([
      { issue: 'PLAT-1', status: 'Open', result: 'Possible conflict', decision: d.title },
    ]);
  });
});

describe('list-open-conflicts', () => {
  it('drops flags on issues the caller cannot open and on decisions they cannot see', async () => {
    const d = decision();
    const hiddenDecision = decision({
      scope: { jiraProjects: ['HR'], labels: [], components: [], confluenceSpaces: [] },
    });
    await seed(d, hiddenDecision);
    await store.putFlag(flag(d, 'PLAT-1'), undefined);
    await store.putFlag(flag(d, 'PLAT-2'), undefined); // restricted issue
    await store.putFlag(flag(hiddenDecision, 'HR-3'), undefined);
    await store.putFlag(flag(d, 'PLAT-4', { status: 'overridden' }), undefined); // resolved
    issueLookup.mockImplementation((_who, id) => Promise.resolve(id === '1' ? item('PLAT-1') : undefined));

    const r = (await actions.listOpenConflicts({})) as {
      conflicts: { issue: string; result: string; status: string }[];
      byDecision: { openConflicts: number }[];
    };
    expect(r.conflicts.map((c) => c.issue)).toEqual(['PLAT-1']);
    expect(r.conflicts[0]).toMatchObject({ result: 'Possible conflict', status: 'Open' });
    expect(r.byDecision).toEqual([{ decision: d.title, openConflicts: 1 }]);
    expect(JSON.stringify(r)).not.toMatch(/HR-3|PLAT-2|PLAT-4/);
  });

  it('filters by project', async () => {
    const d = decision();
    await seed(d);
    await store.putFlag(flag(d, 'PLAT-1'), undefined);
    issueLookup.mockResolvedValue(item('PLAT-1'));
    const r = (await actions.listOpenConflicts({ projectKey: 'MOB' })) as { conflicts: unknown[] };
    expect(r.conflicts).toEqual([]);
  });
});

describe('propose-decision', () => {
  const who = { principal: { accountId: 'bob' } };
  const ok = {
    title: 'PayGate only on mobile',
    decision: 'Mobile apps take card payments only through PayGate.',
    why: 'One PCI scope.',
    projectKeys: 'plat',
    avoidPhrases: 'stripe sdk, call stripe, stripe sdk',
  };

  it('saves an inert draft attributed to the caller from the invocation context', async () => {
    const r = await actions.proposeDecision(
      { ...ok, sourceLink: 'https://acme.atlassian.net/wiki/spaces/ENG/pages/3473409/Decisions' },
      who,
    );
    expect(r).toMatchObject({ saved: true, alreadyProposed: false });
    const [d] = [...store.decisions.values()];
    expect(d).toMatchObject({
      status: 'draft',
      createdBy: 'bob',
      deciders: [],
      sourceType: 'confluence_page',
      sourceUrl: '/wiki/pages/viewpage.action?pageId=3473409',
      scope: { jiraProjects: ['PLAT'] },
      rules: { contradictionPhrases: ['stripe sdk', 'call stripe'] },
    });
    expect(store.flags.size).toBe(0);
  });

  it('is idempotent for the same page and statement', async () => {
    const input = { ...ok, sourceLink: '/wiki/spaces/ENG/pages/9/x' };
    await actions.proposeDecision(input, who);
    expect(await actions.proposeDecision(input, who)).toMatchObject({ saved: false, alreadyProposed: true });
    expect(store.decisions.size).toBe(1);
  });

  it('never trusts a link to another host', async () => {
    await actions.proposeDecision({ ...ok, sourceLink: 'https://evil.example.com/wiki/pages/1' }, who);
    const [d] = [...store.decisions.values()];
    expect(d?.sourceType).toBe('manual');
    expect(d?.sourceUrl).toBe('');
  });

  const errorOf = (r: Record<string, unknown>) => String(r.error);

  it('saves nothing without a caller identity', async () => {
    expect(errorOf(await actions.proposeDecision(ok, {}))).toContain('nothing was saved');
    expect(errorOf(await actions.proposeDecision(ok))).toContain('nothing was saved');
    expect(store.decisions.size).toBe(0);
  });

  it('saves nothing for invalid keys, "*", or projects the caller cannot browse', async () => {
    expect(errorOf(await actions.proposeDecision({ ...ok, projectKeys: 'PLAT, *' }, who))).toContain('*');
    expect(errorOf(await actions.proposeDecision({ ...ok, projectKeys: 'HR' }, who))).toContain('HR');
    expect(store.decisions.size).toBe(0);
  });

  it('asks for a project instead of guessing, and uses the viewed issue project when there is one', async () => {
    const noProject = { ...ok, projectKeys: '' };
    expect(await actions.proposeDecision(noProject, who)).toHaveProperty('needsInput');
    const r = await actions.proposeDecision(
      { ...noProject, context: { jira: { issueKey: 'PLAT-7', projectKey: 'PLAT' } } },
      who,
    );
    expect(r).toMatchObject({ saved: true, draft: { projects: ['PLAT'], source: 'PLAT-7' } });
  });

  it('rejects too-short or oversized decisions', async () => {
    expect(await actions.proposeDecision({ ...ok, decision: 'ok' }, who)).toMatchObject({
      error: 'Invalid input',
    });
    expect(await actions.proposeDecision({ ...ok, decision: 'x'.repeat(501) }, who)).toMatchObject({
      error: 'Invalid input',
    });
    expect(store.decisions.size).toBe(0);
  });
});
