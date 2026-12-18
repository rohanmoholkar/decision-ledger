/**
 * Rovo actions (read-only, actionVerb GET). Rovo may explain and propose; it never decides.
 * - Inputs are produced by an LLM, so every input is Zod-validated and NEVER used for authorization.
 * - The caller's identity comes from `context.accountId`; every data access is checked as that user.
 * - Results are deterministic (same matcher as the issue panel) and contain only stored, minimal excerpts.
 */
import api, { route } from '@forge/api';
import { z } from 'zod';
import { compileRules, matchText } from '../domain/matcher';
import { isInScope } from '../domain/scope';
import type { Decision } from '../domain/types';
import { getIssue, searchIssuesPage } from '../jira/client';
import { canBrowseProject } from '../jira/permissions';
import { SqlStore } from '../storage/sqlStore';

const store = new SqlStore();
const MAX_RESULTS = 10;

const issueKeyRe = /^[A-Z][A-Z0-9_]{0,9}-\d{1,9}$/;
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined),
    z.string().max(max).optional(),
  );

const actionContext = z
  .object({
    jira: z
      .object({ issueKey: z.unknown().optional(), projectKey: z.unknown().optional() })
      .loose()
      .optional(),
  })
  .loose()
  .optional();

const searchInput = z.object({
  query: optionalText(200),
  projectKey: optionalText(10),
  context: actionContext,
});
const explainInput = z.object({ decision: z.string().trim().min(1).max(200), context: actionContext });
const checkInput = z.object({
  text: z.string().trim().min(1).max(20_000),
  projectKey: optionalText(10),
  context: actionContext,
});
const affectingInput = z.object({ issueKey: optionalText(20), context: actionContext });
const openInput = z.object({ projectKey: optionalText(10), context: actionContext });

/** Plain-language labels, so the agent never has to translate internal enum values. */
const RESULT_TEXT: Record<string, string> = {
  POSSIBLE_CONFLICT: 'Possible conflict',
  REVIEW_REQUIRED: 'Review suggested',
  NO_CONFLICT: 'No conflict',
};
const FLAG_TEXT: Record<string, string> = {
  open: 'Open',
  acknowledged: 'Acknowledged, not yet resolved',
  overridden: 'Overridden with a reason',
  false_positive: 'Marked not a conflict',
  cleared: 'Cleared',
};
const OPEN_SCAN = 30;

type ActionResult = Record<string, unknown>;

function contextProjectKey(ctx: z.infer<typeof actionContext>): string | undefined {
  const k = ctx?.jira?.projectKey;
  return typeof k === 'string' && /^[A-Z][A-Z0-9_]{0,9}$/.test(k) ? k : undefined;
}
function contextIssueKey(ctx: z.infer<typeof actionContext>): string | undefined {
  const k = ctx?.jira?.issueKey;
  return typeof k === 'string' && issueKeyRe.test(k) ? k : undefined;
}

/** Visible = the user can browse at least one project in the decision's scope. */
async function visibleApproved(): Promise<Decision[]> {
  const cache = new Map<string, boolean>();
  const canBrowse = async (k: string) => {
    if (k === '*') return true;
    const key = k.toUpperCase();
    if (!cache.has(key)) cache.set(key, await canBrowseProject(key));
    return cache.get(key) === true;
  };
  const out: Decision[] = [];
  for (const d of await store.listDecisions('approved', 300)) {
    for (const p of d.scope.jiraProjects) {
      if (await canBrowse(p)) {
        out.push(d);
        break;
      }
    }
  }
  return out;
}

const userSchema = z.object({ accountId: z.string(), displayName: z.string() }).loose();

/** Display names for account ids (as the user). Falls back to the id if the user cannot see the profile. */
async function names(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    [...new Set(ids)].slice(0, 20).map(async (accountId) => {
      try {
        const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`, {
          headers: { Accept: 'application/json' },
        });
        const u = res.ok ? userSchema.safeParse(await res.json()) : null;
        out[accountId] = u?.success ? u.data.displayName : 'a teammate';
      } catch {
        out[accountId] = 'a teammate';
      }
    }),
  );
  return out;
}

function summary(d: Decision, who: Record<string, string>) {
  return {
    id: d.id,
    title: d.title,
    decision: d.statement,
    why: d.rationale,
    revision: d.revision,
    projects: d.scope.jiraProjects,
    deciders: d.deciders.map((a) => who[a] ?? 'a teammate'),
    approvedBy: d.approvedBy ? (who[d.approvedBy] ?? 'a teammate') : null,
    approvedOn: d.approvedAt?.slice(0, 10) ?? null,
    sourceLink: d.sourceUrl !== '' ? d.sourceUrl : null,
    contradictionPhrases: d.rules.contradictionPhrases,
  };
}

const textScore = (d: Decision, q: string) => {
  const hay =
    `${d.title} ${d.statement} ${d.rationale} ${d.rules.contradictionPhrases.join(' ')} ${d.rules.subjectTerms.join(' ')}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
};

async function guarded(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof z.ZodError) return { error: 'Invalid input', detail: e.issues[0]?.message ?? '' };
    console.error('rovo action failed', e instanceof Error ? e.message : 'unknown');
    return { error: 'Decision Ledger could not complete this request.' };
  }
}

/** search-decisions: approved decisions the user can see, optionally filtered by words and project. */
export const searchDecisions = (payload: unknown) =>
  guarded(async () => {
    const input = searchInput.parse(payload);
    const project = input.projectKey?.toUpperCase() ?? contextProjectKey(input.context);
    let list = await visibleApproved();
    if (project)
      list = list.filter((d) => d.scope.jiraProjects.some((p) => p === '*' || p.toUpperCase() === project));
    if (input.query) {
      const q = input.query;
      list = list
        .map((d) => ({ d, s: textScore(d, q) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.d);
    }
    const top = list.slice(0, MAX_RESULTS);
    const who = await names(top.flatMap((d) => [...d.deciders, ...(d.approvedBy ? [d.approvedBy] : [])]));
    return { count: list.length, decisions: top.map((d) => summary(d, who)) };
  });

/** explain-decision: the full record for one decision (by id or best title match). */
export const explainDecision = (payload: unknown) =>
  guarded(async () => {
    const { decision } = explainInput.parse(payload);
    const visible = await visibleApproved();
    const exact = visible.find((d) => d.id === decision);
    const best =
      exact ??
      visible
        .map((d) => ({ d, s: textScore(d, decision) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)[0]?.d;
    if (!best) return { found: false, message: 'No approved decision you can see matches that.' };
    const who = await names([...best.deciders, ...(best.approvedBy ? [best.approvedBy] : [])]);
    return { found: true, decision: summary(best, who) };
  });

/**
 * check-text-against-decisions: run the deterministic matcher on proposed text (a plan, a ticket draft).
 * Pure read: nothing is stored or flagged.
 */
export const checkText = (payload: unknown) =>
  guarded(async () => {
    const input = checkInput.parse(payload);
    const project = input.projectKey?.toUpperCase() ?? contextProjectKey(input.context);
    const visible = await visibleApproved();
    const candidates = project
      ? visible.filter((d) => isInScope(d.scope, { projectKey: project, labels: [], components: [] }))
      : visible;
    const results = candidates
      .map((d) => ({ d, m: matchText(input.text, compileRules(d.rules)) }))
      .filter((x) => x.m.result !== 'NO_CONFLICT');
    const who = await names(results.flatMap((x) => x.d.deciders));
    return {
      method: 'Deterministic phrase matching. It misses paraphrases; a person decides what to do.',
      checkedDecisions: candidates.length,
      findings: results.slice(0, MAX_RESULTS).map(({ d, m }) => ({
        result: RESULT_TEXT[m.result] ?? m.result,
        decision: summary(d, who),
        matched: m.hits.map((h) => ({ phrase: h.phrase, snippet: h.snippet, negated: h.negated })),
      })),
    };
  });

/** decisions-affecting-issue: open/resolved flags on an issue and, for an epic, on its child issues. */
export const decisionsAffectingIssue = (payload: unknown) =>
  guarded(async () => {
    const input = affectingInput.parse(payload);
    const key = (input.issueKey?.toUpperCase() ?? contextIssueKey(input.context)) || undefined;
    if (!key || !issueKeyRe.test(key)) return { error: 'Tell me which issue (for example PROJ-123).' };

    const root = await getIssue('user', key);
    if (!root) return { error: `You don't have access to ${key}, or it doesn't exist.` };

    const children = await searchIssuesPage(
      `parent = "${root.key}" ORDER BY updated DESC`,
      undefined,
      25,
      'user',
    ).catch(() => ({ items: [], nextPageToken: undefined }));
    const items = [root, ...children.items];
    const decisions = new Map<string, Decision>();
    const rows: { issue: string; decisionId: string; status: string; result: string }[] = [];
    for (const item of items) {
      for (const f of await store.listFlagsForItem('jira_issue', item.id)) {
        if (f.status === 'cleared') continue;
        if (!decisions.has(f.decisionId)) {
          const d = await store.getDecision(f.decisionId);
          if (d?.status === 'approved') decisions.set(d.id, d);
        }
        if (decisions.has(f.decisionId))
          rows.push({ issue: item.key, decisionId: f.decisionId, status: f.status, result: f.result });
      }
    }
    const inScope = (await visibleApproved()).filter((d) => isInScope(d.scope, root));
    const who = await names([...decisions.values(), ...inScope].flatMap((d) => d.deciders));
    return {
      issue: root.key,
      childIssuesChecked: children.items.length,
      flags: rows.map((r) => ({
        issue: r.issue,
        status: FLAG_TEXT[r.status] ?? r.status,
        result: RESULT_TEXT[r.result] ?? r.result,
        decision: (decisions.get(r.decisionId) as Decision).title,
      })),
      decisionsInScope: inScope.slice(0, MAX_RESULTS).map((d) => summary(d, who)),
    };
  });

/**
 * list-open-conflicts: unresolved flags (open or acknowledged) the user is allowed to see, newest first.
 * Each issue is re-read as the user, so flags on issues they cannot open are never returned or counted.
 */
export const listOpenConflicts = (payload: unknown) =>
  guarded(async () => {
    const input = openInput.parse(payload);
    const project = input.projectKey?.toUpperCase() ?? contextProjectKey(input.context);
    const visible = new Map((await visibleApproved()).map((d) => [d.id, d]));
    let flags = (await store.listUnresolvedFlags(200)).filter(
      (f) => f.itemType === 'jira_issue' && visible.has(f.decisionId),
    );
    if (project) flags = flags.filter((f) => f.itemKey.toUpperCase().startsWith(`${project}-`));

    const scanned = flags.slice(0, OPEN_SCAN);
    const issues = await Promise.all(scanned.map((f) => getIssue('user', f.itemId).catch(() => undefined)));
    const shown = scanned
      .map((f, i) => ({ f, issue: issues[i] }))
      .filter(
        (x): x is { f: (typeof scanned)[number]; issue: NonNullable<(typeof issues)[number]> } =>
          x.issue !== undefined,
      )
      .slice(0, MAX_RESULTS);

    const hits = await Promise.all(shown.map(({ f }) => store.getEvaluationHits(f.lastEvalKey)));
    const perDecision = new Map<string, number>();
    for (const { f } of shown) perDecision.set(f.decisionId, (perDecision.get(f.decisionId) ?? 0) + 1);

    return {
      method: 'Deterministic phrase matching. It misses paraphrases; a person decides what to do.',
      project: project ?? null,
      conflicts: shown.map(({ f, issue }, i) => ({
        issue: issue.key,
        summary: issue.summary.slice(0, 200),
        result: RESULT_TEXT[f.result] ?? f.result,
        status: FLAG_TEXT[f.status] ?? f.status,
        decision: visible.get(f.decisionId)?.title ?? '',
        matched: (hits[i] ?? []).slice(0, 3).map((h) => ({ phrase: h.phrase, snippet: h.snippet })),
      })),
      byDecision: [...perDecision.entries()].map(([id, n]) => ({
        decision: visible.get(id)?.title ?? '',
        openConflicts: n,
      })),
      note:
        shown.length === MAX_RESULTS || flags.length > OPEN_SCAN
          ? 'Showing the most recent conflicts only. The Decision Ledger app and issue panels show the rest.'
          : null,
    };
  });
