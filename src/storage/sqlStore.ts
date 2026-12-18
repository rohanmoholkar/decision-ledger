/** Forge SQL implementation of Store. All statements are parameterized (no string interpolation of input). */
import { sql } from '@forge/sql';
import { z } from 'zod';
import { rulesSchema, scopeSchema } from '../domain/schemas';
import type { ApprovedDecision, Decision, DecisionStatus, Evaluation, Hit, ItemType } from '../domain/types';
import type { AuditEntry, Resolution, Store, StoredFlag } from './store';

interface UpdateResult {
  affectedRows: number;
}

async function rows<T>(query: string, ...params: unknown[]): Promise<T[]> {
  const res = await sql
    .prepare<T>(query)
    .bindParams(...params)
    .execute();
  return res.rows as T[];
}

async function write(query: string, ...params: unknown[]): Promise<number> {
  const res = await sql
    .prepare<UpdateResult>(query)
    .bindParams(...params)
    .execute();
  return (res.rows as unknown as UpdateResult).affectedRows;
}

const num = z.coerce.number();
const nullableNum = z.union([z.null(), z.coerce.number()]);
const json = <T extends z.ZodType>(schema: T) =>
  z.string().transform((s, ctx) => {
    try {
      return schema.parse(JSON.parse(s));
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Corrupt JSON column' });
      return z.NEVER;
    }
  });

const decisionRow = z.object({
  id: z.string(),
  revision: num,
  title: z.string(),
  statement: z.string(),
  rationale: z.string(),
  status: z.enum(['draft', 'approved', 'superseded', 'revoked']),
  scope_json: json(scopeSchema),
  rules_json: json(rulesSchema),
  deciders_json: json(z.array(z.string())),
  source_type: z.enum(['jira_comment', 'confluence_page', 'manual']),
  source_ref: z.string(),
  source_url: z.string(),
  source_excerpt: z.string(),
  supersedes_id: z.string().nullable(),
  created_by: z.string(),
  approved_by: z.string().nullable(),
  approved_at: nullableNum,
  updated_at: num,
});

function toDecision(raw: unknown): Decision {
  const r = decisionRow.parse(raw);
  return {
    id: r.id,
    revision: r.revision,
    title: r.title,
    statement: r.statement,
    rationale: r.rationale,
    status: r.status,
    scope: r.scope_json,
    rules: r.rules_json,
    deciders: r.deciders_json,
    sourceType: r.source_type,
    sourceRef: r.source_ref,
    sourceUrl: r.source_url,
    sourceExcerpt: r.source_excerpt,
    supersedesId: r.supersedes_id,
    createdBy: r.created_by,
    approvedBy: r.approved_by,
    approvedAt: r.approved_at === null ? null : new Date(r.approved_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

const flagRow = z.object({
  item_type: z.enum(['jira_issue', 'confluence_page']),
  item_id: z.string(),
  item_key: z.string(),
  decision_id: z.string(),
  status: z.enum(['open', 'acknowledged', 'overridden', 'false_positive', 'cleared']),
  result: z.enum(['NO_CONFLICT', 'POSSIBLE_CONFLICT', 'REVIEW_REQUIRED']),
  decision_rev: num,
  content_hash: z.string(),
  last_eval_key: z.string(),
  updated_at: num,
});

function toFlag(raw: unknown): StoredFlag {
  const r = flagRow.parse(raw);
  return {
    itemType: r.item_type,
    itemId: r.item_id,
    itemKey: r.item_key,
    decisionId: r.decision_id,
    status: r.status,
    result: r.result,
    decisionRev: r.decision_rev,
    contentHash: r.content_hash,
    lastEvalKey: r.last_eval_key,
    updatedAt: r.updated_at,
  };
}

const resolutionRow = z.object({
  id: z.string(),
  item_type: z.enum(['jira_issue', 'confluence_page']),
  item_id: z.string(),
  decision_id: z.string(),
  decision_rev: num,
  action: z.enum(['acknowledge', 'override', 'false_positive']),
  reason: z.string(),
  actor_account_id: z.string(),
  new_decision_id: z.string().nullable(),
  created_at: num,
});

const hitsSchema = z.array(
  z.object({
    kind: z.enum(['contradiction', 'subject']),
    phrase: z.string(),
    snippet: z.string(),
    negated: z.boolean(),
  }),
);

/**
 * LIMIT is inlined because bound parameters arrive as strings, which MySQL rejects in LIMIT.
 * Safe: the value is always a clamped integer produced here, never user text.
 */
const safeLimit = (n: number, max: number): number =>
  Math.min(Math.max(Math.trunc(Number.isFinite(n) ? n : 1), 1), max);

const ts = (iso: string | null) => (iso === null ? null : Date.parse(iso));

export class SqlStore implements Store {
  async listDecisions(status: DecisionStatus | 'all', limit: number): Promise<Decision[]> {
    const capped = safeLimit(limit, 500);
    const r =
      status === 'all'
        ? await rows(`SELECT * FROM decisions ORDER BY updated_at DESC LIMIT ${capped}`)
        : await rows(
            `SELECT * FROM decisions WHERE status = ? ORDER BY updated_at DESC LIMIT ${capped}`,
            status,
          );
    return r.map(toDecision);
  }

  async getDecision(id: string): Promise<Decision | undefined> {
    const [r] = await rows('SELECT * FROM decisions WHERE id = ?', id);
    return r === undefined ? undefined : toDecision(r);
  }

  async listApproved(): Promise<ApprovedDecision[]> {
    return (await this.listDecisions('approved', 500)).map(({ id, revision, title, scope, rules }) => ({
      id,
      revision,
      title,
      scope,
      rules,
    }));
  }

  async insertDecision(d: Decision): Promise<boolean> {
    const n = await write(
      `INSERT IGNORE INTO decisions (id, revision, title, statement, rationale, status, scope_json, rules_json,
        deciders_json, source_type, source_ref, source_url, source_excerpt, supersedes_id, created_by, approved_by,
        approved_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      d.id,
      d.revision,
      d.title,
      d.statement,
      d.rationale,
      d.status,
      JSON.stringify(d.scope),
      JSON.stringify(d.rules),
      JSON.stringify(d.deciders),
      d.sourceType,
      d.sourceRef,
      d.sourceUrl,
      d.sourceExcerpt,
      d.supersedesId,
      d.createdBy,
      d.approvedBy,
      ts(d.approvedAt),
      Date.parse(d.updatedAt),
      Date.parse(d.updatedAt),
    );
    return n === 1;
  }

  async updateDecision(
    d: Decision,
    expectedRevision: number,
    expectedStatus: DecisionStatus,
  ): Promise<boolean> {
    const n = await write(
      `UPDATE decisions SET revision = ?, title = ?, statement = ?, rationale = ?, status = ?, scope_json = ?,
        rules_json = ?, deciders_json = ?, supersedes_id = ?, approved_by = ?, approved_at = ?, updated_at = ?
       WHERE id = ? AND revision = ? AND status = ?`,
      d.revision,
      d.title,
      d.statement,
      d.rationale,
      d.status,
      JSON.stringify(d.scope),
      JSON.stringify(d.rules),
      JSON.stringify(d.deciders),
      d.supersedesId,
      d.approvedBy,
      ts(d.approvedAt),
      Date.parse(d.updatedAt),
      d.id,
      expectedRevision,
      expectedStatus,
    );
    return n === 1;
  }

  async insertEvaluation(itemType: ItemType, itemId: string, ev: Evaluation, now: number): Promise<boolean> {
    const n = await write(
      `INSERT IGNORE INTO evaluations (eval_key, item_type, item_id, content_hash, decision_id, decision_rev, result,
        hits_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ev.key,
      itemType,
      itemId,
      ev.contentHash,
      ev.decisionId,
      ev.decisionRev,
      ev.result,
      JSON.stringify(ev.hits),
      now,
    );
    return n === 1;
  }

  async getEvaluationHits(evalKey: string): Promise<Hit[]> {
    const [r] = await rows<{ hits_json: string }>(
      'SELECT hits_json FROM evaluations WHERE eval_key = ?',
      evalKey,
    );
    if (!r) return [];
    const parsed = hitsSchema.safeParse(JSON.parse(r.hits_json));
    return parsed.success ? parsed.data : [];
  }

  async getFlag(itemType: ItemType, itemId: string, decisionId: string): Promise<StoredFlag | undefined> {
    const [r] = await rows(
      'SELECT * FROM flags WHERE item_type = ? AND item_id = ? AND decision_id = ?',
      itemType,
      itemId,
      decisionId,
    );
    return r === undefined ? undefined : toFlag(r);
  }

  async listFlagsForItem(itemType: ItemType, itemId: string): Promise<StoredFlag[]> {
    const r = await rows(
      'SELECT * FROM flags WHERE item_type = ? AND item_id = ? ORDER BY updated_at DESC LIMIT 200',
      itemType,
      itemId,
    );
    return r.map(toFlag);
  }

  async putFlag(next: StoredFlag, prev: StoredFlag | undefined): Promise<boolean> {
    if (prev === undefined) {
      const n = await write(
        `INSERT IGNORE INTO flags (item_type, item_id, item_key, decision_id, status, result, decision_rev,
          content_hash, last_eval_key, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        next.itemType,
        next.itemId,
        next.itemKey,
        next.decisionId,
        next.status,
        next.result,
        next.decisionRev,
        next.contentHash,
        next.lastEvalKey,
        next.updatedAt,
      );
      return n === 1;
    }
    const n = await write(
      `UPDATE flags SET item_key = ?, status = ?, result = ?, decision_rev = ?, content_hash = ?, last_eval_key = ?,
        updated_at = ?
       WHERE item_type = ? AND item_id = ? AND decision_id = ? AND status = ? AND decision_rev = ? AND content_hash = ?`,
      next.itemKey,
      next.status,
      next.result,
      next.decisionRev,
      next.contentHash,
      next.lastEvalKey,
      next.updatedAt,
      prev.itemType,
      prev.itemId,
      prev.decisionId,
      prev.status,
      prev.decisionRev,
      prev.contentHash,
    );
    return n === 1;
  }

  async insertResolution(r: Resolution): Promise<void> {
    await write(
      `INSERT INTO resolutions (id, item_type, item_id, decision_id, decision_rev, action, reason, actor_account_id,
        new_decision_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id,
      r.itemType,
      r.itemId,
      r.decisionId,
      r.decisionRev,
      r.action,
      r.reason,
      r.actorAccountId,
      r.newDecisionId,
      r.createdAt,
    );
  }

  async listResolutionsForItem(itemType: ItemType, itemId: string, limit: number): Promise<Resolution[]> {
    const r = await rows(
      `SELECT * FROM resolutions WHERE item_type = ? AND item_id = ? ORDER BY created_at DESC LIMIT ${safeLimit(limit, 100)}`,
      itemType,
      itemId,
    );
    return r.map((raw) => {
      const x = resolutionRow.parse(raw);
      return {
        id: x.id,
        itemType: x.item_type,
        itemId: x.item_id,
        decisionId: x.decision_id,
        decisionRev: x.decision_rev,
        action: x.action,
        reason: x.reason,
        actorAccountId: x.actor_account_id,
        newDecisionId: x.new_decision_id,
        createdAt: x.created_at,
      };
    });
  }

  async insertAudit(a: AuditEntry): Promise<void> {
    await write(
      `INSERT INTO decision_audit (id, decision_id, revision, action, actor_account_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      a.id,
      a.decisionId,
      a.revision,
      a.action,
      a.actorAccountId,
      a.note.slice(0, 1000),
      a.createdAt,
    );
  }

  async countOpenFlagsByDecision(): Promise<Record<string, number>> {
    const r = await rows<{ decision_id: string; n: unknown }>(
      "SELECT decision_id, COUNT(*) AS n FROM flags WHERE status = 'open' GROUP BY decision_id LIMIT 500",
    );
    return Object.fromEntries(r.map((x) => [x.decision_id, Number(x.n)]));
  }

  async listUnresolvedFlags(limit: number): Promise<StoredFlag[]> {
    const r = await rows(
      `SELECT * FROM flags WHERE status IN ('open', 'acknowledged') ORDER BY updated_at DESC LIMIT ${safeLimit(limit, 200)}`,
    );
    return r.map(toFlag);
  }

  async listFlagsForDecision(decisionId: string, limit: number): Promise<StoredFlag[]> {
    const r = await rows(
      `SELECT * FROM flags WHERE decision_id = ? AND status <> 'cleared' ORDER BY updated_at DESC LIMIT ${safeLimit(limit, 200)}`,
      decisionId,
    );
    return r.map(toFlag);
  }

  async listStoredAccounts(limit: number): Promise<{ accountId: string; since: number }[]> {
    const capped = safeLimit(limit, 5000);
    const direct = await rows<{ account_id: unknown; since: unknown }>(
      `SELECT account_id, MIN(t) AS since FROM (
         SELECT created_by AS account_id, created_at AS t FROM decisions
         UNION ALL SELECT approved_by, updated_at FROM decisions WHERE approved_by IS NOT NULL
         UNION ALL SELECT actor_account_id, created_at FROM resolutions
         UNION ALL SELECT actor_account_id, created_at FROM decision_audit
       ) a GROUP BY account_id LIMIT ${capped}`,
    );
    const deciders = await rows<{ deciders_json: unknown; created_at: unknown }>(
      `SELECT deciders_json, created_at FROM decisions WHERE deciders_json <> '[]' LIMIT ${capped}`,
    );
    const out: { accountId: string; since: number }[] = [];
    for (const r of direct) {
      if (typeof r.account_id === 'string') out.push({ accountId: r.account_id, since: Number(r.since) });
    }
    for (const r of deciders) {
      const parsed = json(z.array(z.string())).safeParse(r.deciders_json);
      if (parsed.success)
        for (const a of parsed.data) out.push({ accountId: a, since: Number(r.created_at) });
    }
    return out;
  }

  async eraseAccount(accountId: string, replacement: string): Promise<number> {
    // Account ids are [A-Za-z0-9:-] only, so they cannot contain LIKE wildcards; checked again here.
    if (!/^[A-Za-z0-9:-]{1,128}$/.test(accountId)) return 0;
    let n = 0;
    n += await write('UPDATE decisions SET created_by = ? WHERE created_by = ?', replacement, accountId);
    n += await write('UPDATE decisions SET approved_by = ? WHERE approved_by = ?', replacement, accountId);
    n += await write(
      'UPDATE resolutions SET actor_account_id = ? WHERE actor_account_id = ?',
      replacement,
      accountId,
    );
    n += await write(
      'UPDATE decision_audit SET actor_account_id = ? WHERE actor_account_id = ?',
      replacement,
      accountId,
    );
    const withDecider = await rows<{ id: string; deciders_json: unknown }>(
      'SELECT id, deciders_json FROM decisions WHERE deciders_json LIKE ? LIMIT 500',
      `%"${accountId}"%`,
    );
    for (const r of withDecider) {
      const parsed = json(z.array(z.string())).safeParse(r.deciders_json);
      if (!parsed.success) continue;
      const next = parsed.data.filter((a) => a !== accountId);
      n += await write('UPDATE decisions SET deciders_json = ? WHERE id = ?', JSON.stringify(next), r.id);
    }
    return n;
  }
}
