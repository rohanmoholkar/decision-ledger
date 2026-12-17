import { createHash } from 'node:crypto';
import { compileRules, matchText } from './matcher';
import { isInScope } from './scope';
import type { ApprovedDecision, Evaluation, WorkItem } from './types';

export const MAX_DECISIONS_PER_ITEM = 200;

const sortedLower = (xs: string[]) => [...new Set(xs.map((x) => x.toLowerCase()))].sort();

/**
 * Hash of exactly the fields we evaluate. Changes to anything else (status, assignee, ...)
 * produce the same hash, so those updates are no-ops (DECISIONS.md D-08).
 */
export function contentHash(item: WorkItem): string {
  const canonical = JSON.stringify({
    p: item.projectKey.toUpperCase(),
    s: item.summary,
    t: item.text,
    l: sortedLower(item.labels),
    c: sortedLower(item.components),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/** Idempotency key: one evaluation per (item, content, decision revision). */
export function evaluationKey(
  item: Pick<WorkItem, 'type' | 'id'>,
  hash: string,
  d: Pick<ApprovedDecision, 'id' | 'revision'>,
): string {
  return `${item.type}:${item.id}:${hash}:${d.id}:${d.revision}`;
}

export function evaluateItem(item: WorkItem, decisions: ApprovedDecision[]): Evaluation[] {
  const hash = contentHash(item);
  const text = `${item.summary}\n${item.text}`;
  return decisions
    .filter((d) => isInScope(d.scope, item))
    .slice(0, MAX_DECISIONS_PER_ITEM)
    .map((d) => ({
      ...matchText(text, compileRules(d.rules)),
      decisionId: d.id,
      decisionRev: d.revision,
      contentHash: hash,
      key: evaluationKey(item, hash, d),
    }));
}
