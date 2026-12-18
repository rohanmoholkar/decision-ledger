/** Jira client: restricted comments and issues are detected so capture can fail closed (security review F-1). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let reply: { ok: boolean; status: number; body: unknown } = { ok: true, status: 200, body: {} };
vi.mock('@forge/api', () => {
  const requester = {
    requestJira: () =>
      Promise.resolve({ ok: reply.ok, status: reply.status, json: () => Promise.resolve(reply.body) }),
  };
  return {
    default: { asApp: () => requester, asUser: () => requester },
    route: (s: TemplateStringsArray) => s.join(''),
  };
});
const { getCommentText, issueIsRestricted } = await import('../src/jira/client');

const adf = (text: string) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

beforeEach(() => {
  reply = { ok: true, status: 200, body: {} };
});

describe('getCommentText', () => {
  it('flags role- or group-restricted comments', async () => {
    reply.body = { id: '1', body: adf('Decision: x'), visibility: { type: 'role', value: 'Administrators' } };
    expect(await getCommentText('app', '10', '1')).toMatchObject({ text: 'Decision: x', restricted: true });
  });

  it('treats comments without visibility as open', async () => {
    reply.body = { id: '1', body: adf('Decision: x'), author: { accountId: 'a' }, visibility: null };
    expect(await getCommentText('app', '10', '1')).toEqual({
      text: 'Decision: x',
      authorAccountId: 'a',
      restricted: false,
    });
  });

  it('returns nothing for comments the actor cannot read', async () => {
    reply = { ok: false, status: 404, body: {} };
    expect(await getCommentText('app', '10', '1')).toBeUndefined();
  });
});

describe('issueIsRestricted', () => {
  it('is true for an issue security level, false without one, and true when unknown', async () => {
    reply.body = { fields: { security: { id: '10000', name: 'Staff only' } } };
    expect(await issueIsRestricted('app', '10')).toBe(true);
    reply.body = { fields: { security: null } };
    expect(await issueIsRestricted('app', '10')).toBe(false);
    reply.body = { fields: {} };
    expect(await issueIsRestricted('app', '10')).toBe(false);
    reply = { ok: false, status: 500, body: {} };
    expect(await issueIsRestricted('app', '10')).toBe(true);
    reply = { ok: true, status: 200, body: 'garbage' };
    expect(await issueIsRestricted('app', '10')).toBe(true);
  });
});

describe('getParent', () => {
  it('returns the parent the actor can see, or nothing', async () => {
    const { getParent } = await import('../src/jira/client');
    reply = {
      ok: true,
      status: 200,
      body: { fields: { parent: { id: '10008', key: 'PLAT-8', fields: { summary: 'Analytics' } } } },
    };
    expect(await getParent('user', '10512')).toEqual({ id: '10008', key: 'PLAT-8', summary: 'Analytics' });

    reply = { ok: true, status: 200, body: { fields: {} } };
    expect(await getParent('user', '10512')).toBeUndefined();

    reply = { ok: false, status: 404, body: {} };
    expect(await getParent('user', '10512')).toBeUndefined();
  });
});
