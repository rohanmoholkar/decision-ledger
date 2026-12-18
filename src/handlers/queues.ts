/** Async queue consumers: schema migrations and bounded backfill after a decision is approved or edited. */
import { Queue } from '@forge/events';
import { backfillBodySchema, type BackfillBody } from '../domain/schemas';
import { scopeToJql, searchIssuesPage } from '../jira/client';
import { realDeps } from '../services/deps';
import { evaluateAndRecord } from '../services/evaluation';
import { runMigrations } from '../storage/migrations';
import { SqlStore } from '../storage/sqlStore';

export const MIGRATION_QUEUE = 'schema-migrations';
export const BACKFILL_QUEUE = 'decision-backfill';
export const BACKFILL_MAX_ITEMS = 500;
const PAGE_SIZE = 50;

const migrationQueue = new Queue({ key: MIGRATION_QUEUE });
const backfillQueue = new Queue<BackfillBody>({ key: BACKFILL_QUEUE });
const store = new SqlStore();

/**
 * Trigger (installed/upgraded) and hourly scheduled trigger: ask the consumer to apply pending migrations.
 * A failed push is logged, not thrown: the hourly trigger is the retry (observed: one transient 400).
 */
export async function enqueueMigrations(): Promise<void> {
  try {
    await migrationQueue.push({ body: {} });
  } catch (e) {
    console.warn(
      'could not enqueue migrations; the hourly trigger will retry',
      e instanceof Error ? e.message : 'unknown',
    );
  }
}

/** Consumer: docs-recommended retry loop around migrationRunner.run(). */
export async function runMigrationConsumer(): Promise<void> {
  const deadline = Date.now() + 60_000;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const applied = await runMigrations();
      console.info(`migrations applied: ${applied.length}`);
      return;
    } catch (e) {
      last = e;
      console.warn('migration attempt failed, retrying', e instanceof Error ? e.message : 'unknown');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw last instanceof Error ? last : new Error('migrations failed');
}

export async function enqueueBackfill(decisionId: string, revision: number): Promise<void> {
  await backfillQueue.push({ body: { decisionId, revision, processed: 0 } });
}

/**
 * Consumer: evaluate one page of in-scope issues for one decision, then push the next page.
 * Stops on a stale revision, a non-approved decision, or BACKFILL_MAX_ITEMS. Idempotent per page.
 */
export async function runBackfillConsumer(event: { body?: unknown }): Promise<void> {
  const parsed = backfillBodySchema.safeParse(event.body);
  if (!parsed.success) {
    console.warn('ignored malformed backfill event');
    return;
  }
  const body = parsed.data;
  const d = await store.getDecision(body.decisionId);
  if (d?.status !== 'approved' || d.revision !== body.revision) return;

  const page = await searchIssuesPage(scopeToJql(d.scope), body.nextPageToken, PAGE_SIZE);
  const approved = [{ id: d.id, revision: d.revision, title: d.title, scope: d.scope, rules: d.rules }];
  for (const item of page.items) await evaluateAndRecord(store, realDeps, item, approved);

  const processed = body.processed + page.items.length;
  console.info(`backfill ${d.id} r${d.revision}: ${processed} issues`);
  if (page.nextPageToken && processed < BACKFILL_MAX_ITEMS) {
    await backfillQueue.push({ body: { ...body, nextPageToken: page.nextPageToken, processed } });
  }
}
