/**
 * Dynamic status for the issue-context sidebar section (`jira:issueContext`): shows on every work item,
 * so a possible conflict is visible without anyone adding the panel first.
 *
 * Jira calls this with the issue being viewed (not caller-controlled input). It returns only a count;
 * the details stay behind the panel resolver, which re-checks access as the viewing user.
 */
import { z } from 'zod';
import type { Store } from '../storage/store';
import { SqlStore } from '../storage/sqlStore';

const payloadSchema = z.object({
  extension: z.object({ issue: z.object({ id: z.coerce.string().regex(/^\d+$/) }).loose() }).loose(),
});

export interface ContextStatus {
  status?: {
    type: 'lozenge';
    value: { label: string; type: 'removed' | 'success' };
  };
}

export function statusFor(unresolved: number): ContextStatus {
  if (unresolved > 0) {
    return {
      status: {
        type: 'lozenge',
        value: { label: `${unresolved} possible conflict${unresolved === 1 ? '' : 's'}`, type: 'removed' },
      },
    };
  }
  return { status: { type: 'lozenge', value: { label: 'No conflicts', type: 'success' } } };
}

/** Unresolved (open or acknowledged) flags raised by decisions that are still approved. */
export async function countUnresolved(
  store: Pick<Store, 'listFlagsForItem' | 'getDecision'>,
  issueId: string,
): Promise<number> {
  let n = 0;
  for (const f of await store.listFlagsForItem('jira_issue', issueId)) {
    if (f.status !== 'open' && f.status !== 'acknowledged') continue;
    const d = await store.getDecision(f.decisionId);
    if (d?.status === 'approved') n++;
  }
  return n;
}

export function makeContextStatus(store: Pick<Store, 'listFlagsForItem' | 'getDecision'>) {
  return async (payload: unknown): Promise<ContextStatus> => {
    const parsed = payloadSchema.safeParse(payload);
    if (!parsed.success) return {};
    try {
      return statusFor(await countUnresolved(store, parsed.data.extension.issue.id));
    } catch (e) {
      // Never break the issue view: without a status, Jira shows the section without a lozenge.
      console.error('context status failed', e instanceof Error ? e.name : 'unknown');
      return {};
    }
  };
}

export const contextStatus = makeContextStatus(new SqlStore());
