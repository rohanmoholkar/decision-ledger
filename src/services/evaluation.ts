import { evaluateItem } from '../domain/evaluate';
import { nextFlag } from '../domain/flagState';
import type { ApprovedDecision, EvaluationResult, WorkItem } from '../domain/types';
import type { Store } from '../storage/store';
import type { Deps } from './deps';

export interface EvaluationSummary {
  evaluated: number;
  duplicates: number;
  flagsChanged: number;
  results: Record<string, EvaluationResult>;
}

/**
 * Evaluate one work item against approved decisions and record the outcome.
 * Idempotent: a duplicate delivery hits the evaluations primary key and changes nothing.
 * Flag writes are conditional; on a lost race we re-read once and re-apply (still pure via nextFlag).
 */
export async function evaluateAndRecord(
  store: Store,
  deps: Deps,
  item: WorkItem,
  decisions?: ApprovedDecision[],
): Promise<EvaluationSummary> {
  const list = decisions ?? (await store.listApproved());
  const evals = evaluateItem(item, list);
  const summary: EvaluationSummary = { evaluated: evals.length, duplicates: 0, flagsChanged: 0, results: {} };

  for (const ev of evals) {
    summary.results[ev.decisionId] = ev.result;
    const inserted = await store.insertEvaluation(item.type, item.id, ev, deps.now());
    if (!inserted) {
      summary.duplicates += 1;
      continue;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const prev = await store.getFlag(item.type, item.id, ev.decisionId);
      const next = nextFlag(prev, ev);
      if (next === undefined || next === prev) break;
      const ok = await store.putFlag(
        {
          ...next,
          itemType: item.type,
          itemId: item.id,
          itemKey: item.key,
          decisionId: ev.decisionId,
          lastEvalKey: ev.key,
          updatedAt: deps.now(),
        },
        prev,
      );
      if (ok) {
        summary.flagsChanged += 1;
        break;
      }
    }
  }
  return summary;
}
