import { describe, expect, it } from 'vitest';
import { contentHash, evaluationKey, evaluateItem } from '../src/domain/evaluate';
import { isInScope } from '../src/domain/scope';
import { nextFlag, applyResolution } from '../src/domain/flagState';
import type { ApprovedDecision, WorkItem } from '../src/domain/types';

const item = (over: Partial<WorkItem> = {}): WorkItem => ({
  type: 'jira_issue',
  id: '10001',
  key: 'PORT-1',
  projectKey: 'PORT',
  summary: 'Support IE11 in checkout',
  text: 'Customer asked us to support IE11.',
  labels: ['frontend', 'checkout'],
  components: ['web'],
  ...over,
});

const decision = (over: Partial<ApprovedDecision> = {}): ApprovedDecision => ({
  id: 'd-1',
  revision: 1,
  title: 'No IE11',
  scope: { jiraProjects: ['PORT'], labels: [], components: [], confluenceSpaces: [] },
  rules: { contradictionPhrases: ['support ie11'], aliases: {}, subjectTerms: ['ie11'] },
  ...over,
});

describe('isInScope', () => {
  it('requires the project to be listed (or *)', () => {
    expect(isInScope(decision().scope, item())).toBe(true);
    expect(isInScope(decision().scope, item({ projectKey: 'OTHER' }))).toBe(false);
    expect(isInScope({ ...decision().scope, jiraProjects: ['*'] }, item({ projectKey: 'OTHER' }))).toBe(true);
  });

  it('treats an empty project list as out of scope (fail closed)', () => {
    expect(isInScope({ ...decision().scope, jiraProjects: [] }, item())).toBe(false);
  });

  it('applies label and component filters (OR within, AND across), case-insensitively', () => {
    const s = { ...decision().scope, labels: ['Frontend'], components: ['WEB', 'api'] };
    expect(isInScope(s, item())).toBe(true);
    expect(isInScope(s, item({ labels: ['backend'] }))).toBe(false);
    expect(isInScope(s, item({ components: [] }))).toBe(false);
  });

  it('matches project keys case-insensitively', () => {
    expect(isInScope({ ...decision().scope, jiraProjects: ['port'] }, item())).toBe(true);
  });
});

describe('contentHash (idempotency input)', () => {
  it('is stable across label/component ordering and case', () => {
    expect(contentHash(item({ labels: ['a', 'B'] }))).toBe(contentHash(item({ labels: ['b', 'A'] })));
  });

  it('ignores fields we do not evaluate (assignee/status changes are no-ops)', () => {
    const a = contentHash(item());
    const withExtra: WorkItem & { status: string; assignee: string } = {
      ...item(),
      status: 'Done',
      assignee: 'x',
    };
    const b = contentHash(withExtra);
    expect(a).toBe(b);
  });

  it('changes when evaluated text changes', () => {
    expect(contentHash(item())).not.toBe(contentHash(item({ text: 'changed' })));
  });

  it('is a 64-char hex sha256', () => {
    expect(contentHash(item())).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('evaluationKey', () => {
  it('changes with decision revision so revised rules re-evaluate', () => {
    const h = contentHash(item());
    expect(evaluationKey(item(), h, decision())).not.toBe(
      evaluationKey(item(), h, decision({ revision: 2 })),
    );
  });

  it('is identical for duplicate deliveries of the same event', () => {
    const h = contentHash(item());
    expect(evaluationKey(item(), h, decision())).toBe(evaluationKey(item(), h, decision()));
  });
});

describe('evaluateItem', () => {
  it('only evaluates in-scope decisions', () => {
    const out = evaluateItem(item(), [
      decision(),
      decision({ id: 'd-2', scope: { ...decision().scope, jiraProjects: ['X'] } }),
    ]);
    expect(out.map((e) => e.decisionId)).toEqual(['d-1']);
    expect(out[0]?.result).toBe('POSSIBLE_CONFLICT');
  });

  it('evaluates summary and body together', () => {
    const out = evaluateItem(item({ summary: 'Checkout tweaks', text: 'please support IE 11' }), [
      decision(),
    ]);
    expect(out[0]?.result).toBe('POSSIBLE_CONFLICT');
  });

  it('caps the number of decisions evaluated per item', () => {
    const many = Array.from({ length: 1000 }, (_, i) => decision({ id: `d-${i}` }));
    expect(evaluateItem(item(), many).length).toBeLessThanOrEqual(200);
  });
});

describe('nextFlag state machine', () => {
  const ev = (result: 'NO_CONFLICT' | 'POSSIBLE_CONFLICT' | 'REVIEW_REQUIRED', rev = 1, hash = 'h1') => ({
    result,
    decisionRev: rev,
    contentHash: hash,
  });

  it('does not create a flag for NO_CONFLICT', () => {
    expect(nextFlag(undefined, ev('NO_CONFLICT'))).toBeUndefined();
  });

  it('opens a flag on first conflict', () => {
    expect(nextFlag(undefined, ev('POSSIBLE_CONFLICT'))?.status).toBe('open');
    expect(nextFlag(undefined, ev('REVIEW_REQUIRED'))?.status).toBe('open');
  });

  it('is a no-op for an identical duplicate evaluation', () => {
    const f = {
      status: 'acknowledged' as const,
      decisionRev: 1,
      contentHash: 'h1',
      result: 'POSSIBLE_CONFLICT' as const,
    };
    expect(nextFlag(f, ev('POSSIBLE_CONFLICT'))).toEqual(f);
  });

  it('keeps false positives until the decision revision changes', () => {
    const f = {
      status: 'false_positive' as const,
      decisionRev: 1,
      contentHash: 'h1',
      result: 'POSSIBLE_CONFLICT' as const,
    };
    expect(nextFlag(f, ev('POSSIBLE_CONFLICT', 1, 'h2'))?.status).toBe('false_positive');
    expect(nextFlag(f, ev('POSSIBLE_CONFLICT', 2, 'h2'))?.status).toBe('open');
  });

  it('keeps overrides for the same decision revision', () => {
    const f = {
      status: 'overridden' as const,
      decisionRev: 1,
      contentHash: 'h1',
      result: 'POSSIBLE_CONFLICT' as const,
    };
    expect(nextFlag(f, ev('POSSIBLE_CONFLICT', 1, 'h2'))?.status).toBe('overridden');
  });

  it('re-opens an acknowledged flag when the work changes but still conflicts', () => {
    const f = {
      status: 'acknowledged' as const,
      decisionRev: 1,
      contentHash: 'h1',
      result: 'POSSIBLE_CONFLICT' as const,
    };
    expect(nextFlag(f, ev('POSSIBLE_CONFLICT', 1, 'h2'))?.status).toBe('open');
  });

  it('clears a flag when the conflict goes away', () => {
    const f = {
      status: 'open' as const,
      decisionRev: 1,
      contentHash: 'h1',
      result: 'POSSIBLE_CONFLICT' as const,
    };
    expect(nextFlag(f, ev('NO_CONFLICT', 1, 'h2'))?.status).toBe('cleared');
  });

  it('re-opens a cleared flag if the conflict comes back', () => {
    const f = {
      status: 'cleared' as const,
      decisionRev: 1,
      contentHash: 'h2',
      result: 'NO_CONFLICT' as const,
    };
    expect(nextFlag(f, ev('POSSIBLE_CONFLICT', 1, 'h3'))?.status).toBe('open');
  });
});

describe('applyResolution', () => {
  it('allows open -> acknowledged / overridden / false_positive', () => {
    expect(applyResolution('open', 'acknowledge')).toBe('acknowledged');
    expect(applyResolution('open', 'override')).toBe('overridden');
    expect(applyResolution('open', 'false_positive')).toBe('false_positive');
  });

  it('allows escalating an acknowledged flag to override or false positive', () => {
    expect(applyResolution('acknowledged', 'override')).toBe('overridden');
  });

  it('rejects resolving a cleared or already-final flag', () => {
    expect(applyResolution('cleared', 'acknowledge')).toBeNull();
    expect(applyResolution('false_positive', 'override')).toBeNull();
  });
});
