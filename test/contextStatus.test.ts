/** Sidebar status for every work item: counts only unresolved flags from decisions that are still approved. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/storage/sqlStore', () => ({ SqlStore: vi.fn() }));
const { countUnresolved, makeContextStatus, statusFor } = await import('../src/handlers/contextStatus');

type Flag = { decisionId: string; status: string };
const fakeStore = (flags: Flag[], decisions: Record<string, string>) => ({
  listFlagsForItem: vi.fn(async () => flags as never),
  getDecision: vi.fn(async (id: string) =>
    decisions[id] ? ({ status: decisions[id] } as never) : undefined,
  ),
});
const payload = (id: unknown) => ({ cloudId: 'c', extension: { type: 'jira:issueContext', issue: { id } } });

describe('issue context status', () => {
  it('labels one, several and no conflicts', () => {
    expect(statusFor(1).status?.value).toEqual({ label: '1 possible conflict', type: 'removed' });
    expect(statusFor(3).status?.value.label).toBe('3 possible conflicts');
    expect(statusFor(0).status?.value).toEqual({ label: 'No conflicts', type: 'success' });
  });

  it('counts open and acknowledged flags from approved decisions only', async () => {
    const store = fakeStore(
      [
        { decisionId: 'a', status: 'open' },
        { decisionId: 'b', status: 'acknowledged' },
        { decisionId: 'c', status: 'overridden' },
        { decisionId: 'd', status: 'open' },
        { decisionId: 'e', status: 'open' },
      ],
      { a: 'approved', b: 'approved', c: 'approved', d: 'revoked' },
    );
    expect(await countUnresolved(store, '10001')).toBe(2);
  });

  it('reads the issue Jira passes in and degrades to no status on bad input or errors', async () => {
    const store = fakeStore([{ decisionId: 'a', status: 'open' }], { a: 'approved' });
    const handler = makeContextStatus(store);
    expect((await handler(payload('10001'))).status?.value.label).toBe('1 possible conflict');
    expect(store.listFlagsForItem).toHaveBeenCalledWith('jira_issue', '10001');

    expect(await handler(payload('PLAT-1'))).toEqual({});
    expect(await handler({})).toEqual({});

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing = makeContextStatus({
      listFlagsForItem: async () => {
        throw new Error('db down');
      },
      getDecision: async () => undefined,
    });
    expect(await failing(payload('10001'))).toEqual({});
  });
});
