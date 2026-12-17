/** Resolver for the Jira issue panel. Every function re-checks access as the calling user (fail closed). */
import Resolver from '@forge/resolver';
import { resolveSchema } from '../domain/schemas';
import type { Decision, FlagStatus, Hit } from '../domain/types';
import { getIssue } from '../jira/client';
import { canEditIssue } from '../jira/permissions';
import { resolveFlag } from '../services/resolve';
import { realDeps, UserError } from '../services/deps';
import { evaluateAndRecord } from '../services/evaluation';
import { SqlStore } from '../storage/sqlStore';
import { parseContext, requireIssue, safely, type ResolverContext } from './common';
import {
  echo,
  relatedWorkItems,
  teamsForProject,
  type GraphTeam,
  type Probe,
  type RelatedWorkItem,
} from '../twg/graph';

const store = new SqlStore();

export interface PanelFlag {
  decisionId: string;
  decisionRev: number;
  status: FlagStatus;
  result: string;
  hits: Hit[];
  decision: {
    title: string;
    statement: string;
    rationale: string;
    deciders: string[];
    approvedBy: string | null;
    approvedAt: string | null;
    source: { url: string; excerpt: string } | 'restricted' | null;
  };
}

export interface PanelState {
  issueKey: string;
  canResolve: boolean;
  flags: PanelFlag[];
  drafts: { id: string; title: string; statement: string }[];
  history: {
    action: string;
    actorAccountId: string;
    reason: string;
    createdAt: number;
    decisionId: string;
  }[];
}

/** Show a decision's source only if this user can see it (a Jira comment lives on an issue). */
async function visibleSource(
  d: Decision,
  cache: Map<string, boolean>,
): Promise<PanelFlag['decision']['source']> {
  if (d.sourceType === 'manual' || d.sourceUrl === '') return null;
  if (d.sourceType === 'jira_comment') {
    const sourceIssueId = d.sourceRef.split(':')[0] ?? '';
    if (!cache.has(sourceIssueId))
      cache.set(sourceIssueId, (await getIssue('user', sourceIssueId)) !== undefined);
    return cache.get(sourceIssueId) ? { url: d.sourceUrl, excerpt: d.sourceExcerpt } : 'restricted';
  }
  return 'restricted';
}

async function loadState(ctx: ResolverContext): Promise<PanelState> {
  const issue = requireIssue(ctx);
  // Fail closed: if this user cannot read the issue as themselves, show nothing.
  const visible = await getIssue('user', issue.id);
  if (!visible) throw new UserError('FORBIDDEN', 'You do not have access to this issue');

  const flags = await store.listFlagsForItem('jira_issue', issue.id);
  const sourceCache = new Map<string, boolean>();
  const out: PanelFlag[] = [];
  for (const f of flags) {
    if (f.status === 'cleared') continue;
    const d = await store.getDecision(f.decisionId);
    if (d?.status !== 'approved') continue;
    out.push({
      decisionId: f.decisionId,
      decisionRev: f.decisionRev,
      status: f.status,
      result: f.result,
      hits: await store.getEvaluationHits(f.lastEvalKey),
      decision: {
        title: d.title,
        statement: d.statement,
        rationale: d.rationale,
        deciders: d.deciders,
        approvedBy: d.approvedBy,
        approvedAt: d.approvedAt,
        source: await visibleSource(d, sourceCache),
      },
    });
  }
  const order: Record<FlagStatus, number> = {
    open: 0,
    acknowledged: 1,
    overridden: 2,
    false_positive: 3,
    cleared: 4,
  };
  out.sort((a, b) => order[a.status] - order[b.status]);

  const drafts = (await store.listDecisions('draft', 500))
    .filter((d) => d.sourceType === 'jira_comment' && d.sourceRef.startsWith(`${issue.id}:`))
    .map((d) => ({ id: d.id, title: d.title, statement: d.statement }));

  const history = (await store.listResolutionsForItem('jira_issue', issue.id, 10)).map((r) => ({
    action: r.action,
    actorAccountId: r.actorAccountId,
    reason: r.reason,
    createdAt: r.createdAt,
    decisionId: r.decisionId,
  }));

  return { issueKey: visible.key, canResolve: await canEditIssue(issue.id), flags: out, drafts, history };
}

const resolver = new Resolver();

resolver.define('getIssueState', ({ context }) => safely(() => loadState(parseContext(context))));

resolver.define('recheckIssue', ({ context }) =>
  safely(async () => {
    const ctx = parseContext(context);
    const issue = requireIssue(ctx);
    if (!(await getIssue('user', issue.id)))
      throw new UserError('FORBIDDEN', 'You do not have access to this issue');
    const item = await getIssue('app', issue.id);
    if (item) await evaluateAndRecord(store, realDeps, item);
    return loadState(ctx);
  }),
);

resolver.define('resolveFlag', ({ payload, context }) =>
  safely(async () => {
    const ctx = parseContext(context);
    const issue = requireIssue(ctx);
    const input = resolveSchema.parse(payload);
    if (!(await canEditIssue(issue.id)))
      throw new UserError('FORBIDDEN', 'Only people who can edit this issue can resolve its flags');
    const decision = await store.getDecision(input.decisionId);
    if (decision?.status !== 'approved') throw new UserError('NOT_FOUND', 'Decision not found');
    const r = await resolveFlag(
      store,
      realDeps,
      { ...input, itemType: 'jira_issue', itemId: issue.id },
      ctx.accountId,
    );
    return { ...r, state: await loadState(ctx) };
  }),
);

export interface GraphContext {
  echo: Probe<string>;
  related: Probe<RelatedWorkItem[]>;
  teams: Probe<GraphTeam[]>;
}

/** Teamwork Graph read (as the viewing user). Never blocks the panel; failures are reported, not thrown. */
resolver.define('getGraphContext', ({ context }) =>
  safely(async (): Promise<GraphContext> => {
    const ctx = parseContext(context);
    const issue = requireIssue(ctx);
    if (!(await getIssue('user', issue.id)))
      throw new UserError('FORBIDDEN', 'You do not have access to this issue');
    const cloudId = ctx.cloudId;
    const projectId = ctx.extension?.project?.id;
    if (cloudId === undefined) {
      const missing = { ok: false as const, reason: 'Site id not available in this context' };
      return { echo: missing, related: missing, teams: missing };
    }
    const [e, related, teams] = await Promise.all([
      echo(),
      relatedWorkItems(cloudId, issue.id),
      projectId !== undefined
        ? teamsForProject(cloudId, projectId)
        : Promise.resolve({ ok: false as const, reason: 'Project id not available' }),
    ]);
    console.info(
      'twg probe',
      JSON.stringify({
        echo: e.ok ? 'ok' : e.reason,
        related: related.ok ? related.data.length : related.reason,
        teams: teams.ok ? teams.data.length : teams.reason,
      }),
    );
    return { echo: e, related, teams };
  }),
);

export const handler = resolver.getDefinitions();
