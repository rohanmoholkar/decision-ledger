import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { query: string; variables: unknown }[] = [];
let respond: () => { ok: boolean; status: number; body: string } = () => ({
  ok: true,
  status: 200,
  body: '{}',
});

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestTeamworkGraph: (query: string, variables: unknown) => {
        calls.push({ query, variables });
        const r = respond();
        return Promise.resolve({ ok: r.ok, status: r.status, text: () => Promise.resolve(r.body) });
      },
    }),
  },
}));

const graph = await import('../src/twg/graph');

const json = (data: unknown) => () => ({ ok: true, status: 200, body: JSON.stringify(data) });

beforeEach(() => {
  calls.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('Teamwork Graph client', () => {
  it('builds ARIs and named queries, as the user', async () => {
    respond = json({ data: { jiraSpaceWorkItems: { edges: [] } } });
    await graph.spaceWorkItems('cloud-1', '10023');
    expect(calls[0]?.query).toContain('query decisionLedger_spaceWork');
    expect(calls[0]?.variables).toEqual({ spaceAri: 'ari:cloud:jira:cloud-1:project/10023' });
    expect(graph.issueAri('c', '5')).toBe('ari:cloud:jira:c:issue/5');
  });

  it('caps page size at the curated-query limit of 25', async () => {
    respond = json({ data: { jiraSpaceWorkItems: { edges: [] } } });
    await graph.spaceWorkItems('c', '1', 500);
    await graph.spaceWorkItems('c', '1', 0);
    expect(calls[0]?.query).toContain('first: 25');
    expect(calls[1]?.query).toContain('first: 1');
  });

  it('parses work items and skips nodes of other types', async () => {
    respond = json({
      data: {
        jiraSpaceWorkItems: {
          edges: [
            {
              node: {
                __typename: 'JiraWorkItem',
                id: 'a',
                key: 'PLAT-1',
                summary: 'Call Stripe',
                webUrl: 'u',
              },
            },
            { node: null },
            { node: { __typename: 'Other' } },
          ],
        },
      },
    });
    expect(await graph.spaceWorkItems('c', '1')).toEqual({
      ok: true,
      data: [{ key: 'PLAT-1', summary: 'Call Stripe', url: 'u' }],
    });
  });

  it('parses teams', async () => {
    respond = json({
      data: { atlassianTeamsBySpace: { edges: [{ node: { id: 't1', displayName: 'Payments' } }] } },
    });
    expect(await graph.teamsForProject('c', '1')).toEqual({
      ok: true,
      data: [{ id: 't1', name: 'Payments' }],
    });
  });

  it('degrades instead of throwing on HTTP errors, GraphQL errors and garbage', async () => {
    respond = () => ({ ok: false, status: 403, body: 'nope' });
    const denied = await graph.teamsForProject('c', '1');
    expect(denied.ok).toBe(false);
    expect(denied.ok ? '' : denied.reason).toContain('403');

    respond = json({ errors: [{ message: 'In evaluation not implemented yet' }] });
    expect(await graph.relatedWorkItems('c', '1')).toEqual({
      ok: false,
      reason: 'In evaluation not implemented yet',
    });

    respond = () => ({ ok: true, status: 200, body: 'not json' });
    expect((await graph.echo()).ok).toBe(false);

    respond = json({ data: { atlassianTeamsBySpace: { edges: 'bad' } } });
    expect(await graph.teamsForProject('c', '1')).toEqual({ ok: false, reason: 'Unexpected teams shape' });
  });

  it('keeps partial data when GraphQL returns data and errors together', async () => {
    respond = json({ data: { echo: 'decision-ledger' }, errors: [{ message: 'partial' }] });
    expect(await graph.echo()).toEqual({ ok: true, data: 'decision-ledger' });
  });
});
