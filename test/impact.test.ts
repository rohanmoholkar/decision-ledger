import { describe, expect, it } from 'vitest';
import { annotateRecent, countByStatus, visibleWork } from '../src/services/impact';
import type { StoredFlag } from '../src/storage/store';
import type { FlagStatus } from '../src/domain/types';

const flag = (key: string, status: FlagStatus, updatedAt = 1): StoredFlag => ({
  itemType: 'jira_issue',
  itemId: key.replace(/\D/g, ''),
  itemKey: key,
  decisionId: 'd1',
  status,
  result: 'POSSIBLE_CONFLICT',
  decisionRev: 1,
  contentHash: 'h',
  lastEvalKey: 'e',
  updatedAt,
});

describe('visibleWork', () => {
  it('drops flags on issues the viewer cannot open, and never counts them', () => {
    const flags = [flag('PLAT-1', 'open'), flag('SECRET-2', 'open'), flag('PLAT-3', 'overridden')];
    const issues = [
      { key: 'PLAT-1', summary: 'Call Stripe' },
      undefined,
      { key: 'PLAT-3', summary: 'Stripe js' },
    ];
    const work = visibleWork(flags, issues);
    expect(work.map((w) => w.key)).toEqual(['PLAT-1', 'PLAT-3']);
    expect(countByStatus(work)).toEqual({ open: 1, acknowledged: 0, overridden: 1, false_positive: 0 });
  });

  it('ignores cleared flags and uses the live issue key (issues can move)', () => {
    const work = visibleWork(
      [flag('OLD-1', 'cleared'), flag('OLD-2', 'acknowledged')],
      [
        { key: 'NEW-1', summary: 'a' },
        { key: 'NEW-2', summary: 'b' },
      ],
    );
    expect(work).toEqual([
      { key: 'NEW-2', summary: 'b', status: 'acknowledged', result: 'POSSIBLE_CONFLICT', updatedAt: 1 },
    ]);
  });

  it('caps summaries', () => {
    const [w] = visibleWork([flag('A-1', 'open')], [{ key: 'A-1', summary: 'x'.repeat(500) }]);
    expect(w?.summary).toHaveLength(200);
  });
});

describe('annotateRecent', () => {
  it("marks graph items with this decision's flag, case-insensitively, and null otherwise", () => {
    const out = annotateRecent(
      [
        { key: 'PLAT-1', summary: 'a', url: null },
        { key: 'PLAT-9', summary: 'b', url: 'https://x/browse/PLAT-9' },
      ],
      [flag('plat-1', 'false_positive'), flag('PLAT-7', 'open'), flag('PLAT-9', 'cleared')],
    );
    expect(out.map((o) => o.flag)).toEqual(['false_positive', null]);
  });
});
