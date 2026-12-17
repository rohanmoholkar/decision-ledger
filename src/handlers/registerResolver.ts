/** Resolver for the Decision Ledger global page (the decision register). */
import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { z } from 'zod';
import { compileRules, matchText } from '../domain/matcher';
import {
  approveSchema,
  decisionEditSchema,
  getDecisionSchema,
  listDecisionsSchema,
  previewSchema,
  revokeSchema,
} from '../domain/schemas';
import type { Decision } from '../domain/types';
import { canApproveForProjects, canBrowseProject } from '../jira/permissions';
import { approveDecision, createDraft, editDecision, revokeDecision } from '../services/decisions';
import { realDeps, UserError } from '../services/deps';
import { SqlStore } from '../storage/sqlStore';
import { enqueueBackfill } from './queues';
import { parseContext, safely } from './common';

const store = new SqlStore();

/** Per-request cache of BROWSE_PROJECTS checks. */
function browseChecker() {
  const cache = new Map<string, Promise<boolean>>();
  return (key: string) => {
    if (key === '*') return Promise.resolve(true);
    let p = cache.get(key.toUpperCase());
    if (!p) {
      p = canBrowseProject(key);
      cache.set(key.toUpperCase(), p);
    }
    return p;
  };
}

/** A user sees a decision if they can browse at least one project in its scope (fail closed on none). */
async function visibleTo(d: Decision, canBrowse: (k: string) => Promise<boolean>): Promise<boolean> {
  for (const k of d.scope.jiraProjects) if (await canBrowse(k)) return true;
  return false;
}

async function requireApprover(projectKeys: string[]): Promise<void> {
  if (!(await canApproveForProjects(projectKeys))) {
    throw new UserError(
      'FORBIDDEN',
      'You need the "Approve decisions" permission (or project admin) on every project in this decision\'s scope',
    );
  }
}

async function requireBrowseAll(
  projectKeys: string[],
  canBrowse: (k: string) => Promise<boolean>,
): Promise<void> {
  for (const k of projectKeys) {
    if (!(await canBrowse(k))) throw new UserError('FORBIDDEN', `You don't have access to project ${k}`);
  }
}

const resolver = new Resolver();

resolver.define('listDecisions', ({ payload, context }) =>
  safely(async () => {
    parseContext(context);
    const { status } = listDecisionsSchema.parse(payload ?? {});
    const canBrowse = browseChecker();
    const all = await store.listDecisions(status, 300);
    const visible: Decision[] = [];
    for (const d of all) if (await visibleTo(d, canBrowse)) visible.push(d);
    const openFlags = await store.countOpenFlagsByDecision();
    return visible.map((d) => ({ ...d, openFlags: openFlags[d.id] ?? 0 }));
  }),
);

resolver.define('getDecision', ({ payload, context }) =>
  safely(async () => {
    parseContext(context);
    const { id } = getDecisionSchema.parse(payload);
    const d = await store.getDecision(id);
    if (!d || !(await visibleTo(d, browseChecker()))) throw new UserError('NOT_FOUND', 'Decision not found');
    return { decision: d, canApprove: await canApproveForProjects(d.scope.jiraProjects) };
  }),
);

resolver.define('saveDecision', ({ payload, context }) =>
  safely(async () => {
    const ctx = parseContext(context);
    const input = decisionEditSchema.parse(payload);
    const canBrowse = browseChecker();
    await requireBrowseAll(input.scope.jiraProjects, canBrowse);
    if (!input.id) return createDraft(store, realDeps, input, ctx.accountId);

    const cur = await store.getDecision(input.id);
    if (!cur || !(await visibleTo(cur, canBrowse))) throw new UserError('NOT_FOUND', 'Decision not found');
    if (cur.status === 'approved') {
      await requireApprover([...new Set([...cur.scope.jiraProjects, ...input.scope.jiraProjects])]);
    }
    const saved = await editDecision(store, realDeps, input, ctx.accountId);
    if (saved.status === 'approved') await enqueueBackfill(saved.id, saved.revision);
    return saved;
  }),
);

resolver.define('approveDecision', ({ payload, context }) =>
  safely(async () => {
    const ctx = parseContext(context);
    const { id, expectedRevision } = approveSchema.parse(payload);
    const cur = await store.getDecision(id);
    if (!cur) throw new UserError('NOT_FOUND', 'Decision not found');
    await requireApprover(cur.scope.jiraProjects);
    const approved = await approveDecision(store, realDeps, id, expectedRevision, ctx.accountId);
    await enqueueBackfill(approved.id, approved.revision);
    return approved;
  }),
);

resolver.define('revokeDecision', ({ payload, context }) =>
  safely(async () => {
    const ctx = parseContext(context);
    const { id, expectedRevision, reason } = revokeSchema.parse(payload);
    const cur = await store.getDecision(id);
    if (!cur) throw new UserError('NOT_FOUND', 'Decision not found');
    await requireApprover(cur.scope.jiraProjects);
    return revokeDecision(store, realDeps, id, expectedRevision, reason, ctx.accountId);
  }),
);

/** Deterministic rule preview: lets people test phrases before approving. No storage, no side effects. */
resolver.define('previewRules', ({ payload, context }) =>
  safely(async () => {
    parseContext(context);
    const { text, rules } = previewSchema.parse(payload);
    return Promise.resolve(matchText(text, compileRules(rules)));
  }),
);

const projectSearchSchema = z.object({ values: z.array(z.object({ key: z.string(), name: z.string() })) });

resolver.define('listProjects', ({ context }) =>
  safely(async () => {
    parseContext(context);
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/project/search?maxResults=${50}&orderBy=${'name'}`, {
        headers: { Accept: 'application/json' },
      });
    if (!res.ok) return [];
    return projectSearchSchema.parse(await res.json()).values;
  }),
);

export const handler = resolver.getDefinitions();
