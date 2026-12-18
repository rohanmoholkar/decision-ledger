import { createHash } from 'node:crypto';
import { makeTitle, parseDecisionMarkers } from '../domain/marker';
import { scopeSchema, type DecisionEdit } from '../domain/schemas';
import type { Decision } from '../domain/types';
import type { Store } from '../storage/store';
import { UserError, type Deps } from './deps';

const EMPTY_RULES = { contradictionPhrases: [], aliases: {}, subjectTerms: [] };

export interface CommentSource {
  issueId: string;
  issueKey: string;
  projectKey: string;
  commentId: string;
  text: string;
  authorAccountId: string;
}

/** Where a Rovo proposal came from. Ids come from Rovo's deterministic context, never from LLM text. */
export type ProposalSource =
  | { kind: 'confluence_page'; contentId: string }
  | { kind: 'jira_issue'; issueKey: string }
  | { kind: 'chat' };

export interface Proposal {
  title: string;
  statement: string;
  rationale: string;
  /** Already validated, upper-case, and browsable by the actor (checked by the caller). At least one. */
  projectKeys: string[];
  avoidPhrases: string[];
  source: ProposalSource;
  actor: string;
}

export const ROVO_NOTE = 'Transcribed by Rovo. Check it against the source before approving.';

const fingerprint = (text: string) =>
  createHash('sha256')
    .update(text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim())
    .digest('hex')
    .slice(0, 16);

/**
 * Save a Rovo-proposed decision as an inert DRAFT. Rovo proposes; only a person with permission approves.
 * The same statement proposed twice from the same Confluence page is a no-op (unique source_ref).
 */
export async function proposeDraft(
  store: Store,
  deps: Deps,
  p: Proposal,
): Promise<{ decision: Decision; duplicate: boolean }> {
  if (p.projectKeys.length === 0) throw new UserError('INVALID', 'Name at least one Jira project');
  const id = deps.newId();
  const src = p.source;
  const sourceType = src.kind === 'confluence_page' ? 'confluence_page' : 'manual';
  const sourceRef = src.kind === 'confluence_page' ? `${src.contentId}:${fingerprint(p.statement)}` : id;
  const sourceUrl =
    src.kind === 'confluence_page'
      ? `/wiki/pages/viewpage.action?pageId=${src.contentId}`
      : src.kind === 'jira_issue'
        ? `/browse/${src.issueKey}`
        : '';
  const excerpt = [`Decision: ${p.statement}`, p.rationale ? `Why: ${p.rationale}` : '', ROVO_NOTE]
    .filter(Boolean)
    .join('\n');
  const d: Decision = {
    id,
    revision: 0,
    title: (p.title || makeTitle(p.statement)).slice(0, 200),
    statement: p.statement,
    rationale: p.rationale,
    status: 'draft',
    scope: { jiraProjects: p.projectKeys, labels: [], components: [], confluenceSpaces: [] },
    rules: { ...EMPTY_RULES, contradictionPhrases: p.avoidPhrases },
    deciders: [],
    sourceType,
    sourceRef,
    sourceUrl,
    sourceExcerpt: excerpt.slice(0, 1000),
    supersedesId: null,
    createdBy: p.actor,
    approvedBy: null,
    approvedAt: null,
    updatedAt: new Date(deps.now()).toISOString(),
  };
  if (!(await store.insertDecision(d))) {
    const existing = (await store.listDecisions('all', 500)).find(
      (x) => x.sourceType === sourceType && x.sourceRef === sourceRef,
    );
    if (existing) return { decision: existing, duplicate: true };
    throw new UserError('CONFLICT', 'This decision was already proposed');
  }
  await store.insertAudit({
    id: deps.newId(),
    decisionId: id,
    revision: 0,
    action: 'create',
    actorAccountId: p.actor,
    note: `Proposed with Rovo (${src.kind === 'confluence_page' ? `Confluence page ${src.contentId}` : src.kind === 'jira_issue' ? src.issueKey : 'chat'})`,
    createdAt: deps.now(),
  });
  return { decision: d, duplicate: false };
}

/** Create inert drafts from "Decision:" markers in a Jira comment. Re-delivery is a no-op (unique source_ref). */
export async function captureFromJiraComment(
  store: Store,
  deps: Deps,
  src: CommentSource,
): Promise<string[]> {
  const parsed = parseDecisionMarkers(src.text);
  const created: string[] = [];
  for (const [i, p] of parsed.entries()) {
    const scope = scopeSchema.safeParse({
      jiraProjects: [src.projectKey],
      labels: p.labels,
      components: p.components,
      confluenceSpaces: [],
    });
    const now = new Date(deps.now()).toISOString();
    const excerpt = [`Decision: ${p.statement}`, p.rationale ? `Why: ${p.rationale}` : '']
      .filter(Boolean)
      .join('\n');
    const d: Decision = {
      id: deps.newId(),
      revision: 0,
      title: p.title,
      statement: p.statement,
      rationale: p.rationale,
      status: 'draft',
      scope: scope.success
        ? scope.data
        : { jiraProjects: [src.projectKey], labels: [], components: [], confluenceSpaces: [] },
      rules: { ...EMPTY_RULES, contradictionPhrases: p.contradictionPhrases },
      deciders: [src.authorAccountId],
      sourceType: 'jira_comment',
      sourceRef: `${src.issueId}:${src.commentId}:${i}`,
      sourceUrl: `/browse/${src.issueKey}?focusedCommentId=${src.commentId}`,
      sourceExcerpt: excerpt.slice(0, 1000),
      supersedesId: null,
      createdBy: src.authorAccountId,
      approvedBy: null,
      approvedAt: null,
      updatedAt: now,
    };
    if (await store.insertDecision(d)) {
      created.push(d.id);
      await store.insertAudit({
        id: deps.newId(),
        decisionId: d.id,
        revision: 0,
        action: 'create',
        actorAccountId: src.authorAccountId,
        note: `Captured from ${src.issueKey} comment ${src.commentId}`,
        createdAt: deps.now(),
      });
    }
  }
  return created;
}

/** Create a new manual draft. */
export async function createDraft(
  store: Store,
  deps: Deps,
  input: DecisionEdit,
  actor: string,
): Promise<Decision> {
  const id = deps.newId();
  const d: Decision = {
    id,
    revision: 0,
    title: input.title || makeTitle(input.statement),
    statement: input.statement,
    rationale: input.rationale,
    status: 'draft',
    scope: input.scope,
    rules: input.rules,
    deciders: input.deciders,
    sourceType: 'manual',
    sourceRef: id,
    sourceUrl: '',
    sourceExcerpt: '',
    supersedesId: input.supersedesId ?? null,
    createdBy: actor,
    approvedBy: null,
    approvedAt: null,
    updatedAt: new Date(deps.now()).toISOString(),
  };
  await store.insertDecision(d);
  await store.insertAudit({
    id: deps.newId(),
    decisionId: id,
    revision: 0,
    action: 'create',
    actorAccountId: actor,
    note: 'Manual draft',
    createdAt: deps.now(),
  });
  return d;
}

/**
 * Edit a decision. Drafts stay drafts. Editing an APPROVED decision creates a new revision
 * (re-evaluation happens because the revision is part of the evaluation key). The caller must have
 * already checked approver permission for approved decisions (old and new scope).
 */
export async function editDecision(
  store: Store,
  deps: Deps,
  input: DecisionEdit,
  actor: string,
): Promise<Decision> {
  if (!input.id || input.expectedRevision === undefined)
    throw new UserError('INVALID', 'Missing id or revision');
  const cur = await store.getDecision(input.id);
  if (!cur) throw new UserError('NOT_FOUND', 'Decision not found');
  if (cur.status !== 'draft' && cur.status !== 'approved')
    throw new UserError('CONFLICT', `A ${cur.status} decision cannot be edited`);
  if (cur.revision !== input.expectedRevision)
    throw new UserError('CONFLICT', 'This decision changed since you opened it. Reload and try again.');

  const next: Decision = {
    ...cur,
    title: input.title,
    statement: input.statement,
    rationale: input.rationale,
    scope: input.scope,
    rules: input.rules,
    deciders: input.deciders,
    revision: cur.status === 'approved' ? cur.revision + 1 : cur.revision,
    updatedAt: new Date(deps.now()).toISOString(),
  };
  if (!(await store.updateDecision(next, cur.revision, cur.status))) {
    throw new UserError('CONFLICT', 'This decision changed since you opened it. Reload and try again.');
  }
  await store.insertAudit({
    id: deps.newId(),
    decisionId: cur.id,
    revision: next.revision,
    action: 'edit',
    actorAccountId: actor,
    note: '',
    createdAt: deps.now(),
  });
  return next;
}

/** Approve a draft. Caller has verified approver permission for every project in scope. */
export async function approveDecision(
  store: Store,
  deps: Deps,
  id: string,
  expectedRevision: number,
  actor: string,
): Promise<Decision> {
  const cur = await store.getDecision(id);
  if (!cur) throw new UserError('NOT_FOUND', 'Decision not found');
  if (cur.status !== 'draft')
    throw new UserError('CONFLICT', `Only drafts can be approved (this one is ${cur.status})`);
  if (cur.revision !== expectedRevision)
    throw new UserError('CONFLICT', 'This decision changed since you opened it. Reload and try again.');
  if (cur.scope.jiraProjects.length === 0)
    throw new UserError('INVALID', 'Add at least one Jira project to the scope before approving');
  if (cur.rules.contradictionPhrases.length === 0 && cur.rules.subjectTerms.length === 0) {
    throw new UserError('INVALID', 'Add at least one contradiction phrase or subject term before approving');
  }

  const now = deps.now();
  const next: Decision = {
    ...cur,
    status: 'approved',
    revision: cur.revision + 1,
    approvedBy: actor,
    approvedAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  if (!(await store.updateDecision(next, cur.revision, 'draft'))) {
    throw new UserError('CONFLICT', 'Someone else changed this decision. Reload and try again.');
  }
  await store.insertAudit({
    id: deps.newId(),
    decisionId: id,
    revision: next.revision,
    action: 'approve',
    actorAccountId: actor,
    note: '',
    createdAt: now,
  });

  if (cur.supersedesId) {
    const old = await store.getDecision(cur.supersedesId);
    if (old?.status === 'approved') {
      const superseded: Decision = {
        ...old,
        status: 'superseded',
        revision: old.revision + 1,
        updatedAt: new Date(now).toISOString(),
      };
      if (await store.updateDecision(superseded, old.revision, 'approved')) {
        await store.insertAudit({
          id: deps.newId(),
          decisionId: old.id,
          revision: superseded.revision,
          action: 'supersede',
          actorAccountId: actor,
          note: `Superseded by ${id}`,
          createdAt: now,
        });
      }
    }
  }
  return next;
}

/** Revoke an approved decision. Its flags stop showing because the panel only shows approved decisions. */
export async function revokeDecision(
  store: Store,
  deps: Deps,
  id: string,
  expectedRevision: number,
  reason: string,
  actor: string,
): Promise<Decision> {
  const cur = await store.getDecision(id);
  if (!cur) throw new UserError('NOT_FOUND', 'Decision not found');
  if (cur.status !== 'approved' && cur.status !== 'draft')
    throw new UserError('CONFLICT', `This decision is already ${cur.status}`);
  if (cur.revision !== expectedRevision)
    throw new UserError('CONFLICT', 'This decision changed since you opened it. Reload and try again.');
  const now = deps.now();
  const next: Decision = {
    ...cur,
    status: 'revoked',
    revision: cur.revision + 1,
    updatedAt: new Date(now).toISOString(),
  };
  if (!(await store.updateDecision(next, cur.revision, cur.status))) {
    throw new UserError('CONFLICT', 'Someone else changed this decision. Reload and try again.');
  }
  await store.insertAudit({
    id: deps.newId(),
    decisionId: id,
    revision: next.revision,
    action: 'revoke',
    actorAccountId: actor,
    note: reason,
    createdAt: now,
  });
  return next;
}
