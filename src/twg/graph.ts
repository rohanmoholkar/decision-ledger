/**
 * Teamwork Graph READ integration (the API is read-only; see DECISIONS.md D-06).
 * Every call runs as the viewing user, and results are permission-filtered by the graph itself.
 * Failure is non-fatal: callers get { available: false, reason } and the app keeps working.
 */
import api from '@forge/api';
import { z } from 'zod';

const MAX_ROWS = 10;

export type Probe<T> = { ok: true; data: T } | { ok: false; reason: string };

const gqlResponse = z.object({
  data: z.record(z.string(), z.unknown()).nullish(),
  errors: z.array(z.object({ message: z.string() }).loose()).nullish(),
});

async function query(q: string, variables: Record<string, unknown>): Promise<Probe<Record<string, unknown>>> {
  try {
    const res = await api.asUser().requestTeamworkGraph(q, variables);
    const text = await res.text();
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}: ${text.slice(0, 200)}` };
    const parsed = gqlResponse.safeParse(JSON.parse(text));
    if (!parsed.success) return { ok: false, reason: 'Unexpected response shape' };
    const firstError = parsed.data.errors?.[0]?.message;
    if (firstError !== undefined) console.warn('twg graphql error', firstError.slice(0, 300));
    if (firstError !== undefined && !parsed.data.data) return { ok: false, reason: firstError.slice(0, 200) };
    return { ok: true, data: parsed.data.data ?? {} };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message.slice(0, 200) : 'unknown error' };
  }
}

const edges = <T extends z.ZodType>(node: T) =>
  z.object({ edges: z.array(z.object({ node: node.nullable() })).default([]) });

const workItemNode = z
  .object({
    __typename: z.string().optional(),
    id: z.string().optional(),
    key: z.string().nullish(),
    summary: z.string().nullish(),
    webUrl: z.string().nullish(),
  })
  .loose();
const teamNode = z.object({ id: z.string().optional(), displayName: z.string().nullish() }).loose();

export interface RelatedWorkItem {
  key: string;
  summary: string;
  url: string | null;
}
export interface GraphTeam {
  id: string;
  name: string;
}

export const issueAri = (cloudId: string, issueId: string) => `ari:cloud:jira:${cloudId}:issue/${issueId}`;
export const projectAri = (cloudId: string, projectId: string) =>
  `ari:cloud:jira:${cloudId}:project/${projectId}`;

export async function echo(): Promise<Probe<string>> {
  const r = await query('query decisionLedger_echo { echo(myString: "decision-ledger") }', {});
  if (!r.ok) return r;
  return typeof r.data.echo === 'string'
    ? { ok: true, data: r.data.echo }
    : { ok: false, reason: 'No echo returned' };
}

/** Parent/child/linked work items (epic rollup and "what else is connected"). */
export async function relatedWorkItems(cloudId: string, issueId: string): Promise<Probe<RelatedWorkItem[]>> {
  const r = await query(
    `query decisionLedger_related($id: ID!) {
      jiraWorkItemHierarchy(id: $id, first: ${MAX_ROWS}) {
        edges { node { __typename ... on JiraWorkItem { id key summary webUrl } } }
      }
    }`,
    { id: issueAri(cloudId, issueId) },
  );
  if (!r.ok) return r;
  const parsed = edges(workItemNode).safeParse(r.data.jiraWorkItemHierarchy ?? { edges: [] });
  if (!parsed.success) return { ok: false, reason: 'Unexpected hierarchy shape' };
  return {
    ok: true,
    data: parsed.data.edges
      .map((e) => e.node)
      .filter((n): n is z.infer<typeof workItemNode> => n !== null && typeof n.key === 'string')
      .map((n) => ({ key: n.key ?? '', summary: n.summary ?? '', url: n.webUrl ?? null })),
  };
}

/** Most recently updated work items in a Jira space (project) that the user can see. */
export async function spaceWorkItems(
  cloudId: string,
  projectId: string,
  first = MAX_ROWS,
): Promise<Probe<RelatedWorkItem[]>> {
  const n = Math.min(Math.max(Math.trunc(first), 1), 25); // curated queries cap `first` at 25
  const r = await query(
    `query decisionLedger_spaceWork($spaceAri: ID!) {
      jiraSpaceWorkItems(spaceAri: $spaceAri, first: ${n}) {
        edges { node { __typename ... on JiraWorkItem { id key summary webUrl } } }
      }
    }`,
    { spaceAri: projectAri(cloudId, projectId) },
  );
  if (!r.ok) return r;
  const parsed = edges(workItemNode).safeParse(r.data.jiraSpaceWorkItems ?? { edges: [] });
  if (!parsed.success) return { ok: false, reason: 'Unexpected space work items shape' };
  return {
    ok: true,
    data: parsed.data.edges
      .map((e) => e.node)
      .filter((n): n is z.infer<typeof workItemNode> => n !== null && typeof n.key === 'string')
      .map((n) => ({ key: n.key ?? '', summary: n.summary ?? '', url: n.webUrl ?? null })),
  };
}

/** Teams linked to a Jira space (project): "who is affected" by decisions scoped to it. */
export async function teamsForProject(cloudId: string, projectId: string): Promise<Probe<GraphTeam[]>> {
  const r = await query(
    `query decisionLedger_teams($spaceAri: ID!) {
      atlassianTeamsBySpace(spaceAri: $spaceAri, first: ${MAX_ROWS}) {
        edges { node { ... on AtlassianTeam { id displayName } } }
      }
    }`,
    { spaceAri: projectAri(cloudId, projectId) },
  );
  if (!r.ok) return r;
  const parsed = edges(teamNode).safeParse(r.data.atlassianTeamsBySpace ?? { edges: [] });
  if (!parsed.success) return { ok: false, reason: 'Unexpected teams shape' };
  return {
    ok: true,
    data: parsed.data.edges
      .map((e) => e.node)
      .filter((n): n is z.infer<typeof teamNode> => n !== null && typeof n.id === 'string')
      .map((n) => ({ id: n.id ?? '', name: n.displayName ?? 'Unnamed team' })),
  };
}
