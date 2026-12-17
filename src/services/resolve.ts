import { applyResolution } from '../domain/flagState';
import type { Decision, ItemType, ResolutionAction } from '../domain/types';
import type { Store } from '../storage/store';
import { UserError, type Deps } from './deps';

export interface ResolveInput {
  itemType: ItemType;
  itemId: string;
  decisionId: string;
  action: ResolutionAction;
  reason: string;
  proposeSupersedingDecision: boolean;
}

/**
 * Record a human resolution of a flag. The caller has verified the user can edit the item.
 * Override can optionally create a DRAFT that would supersede the decision (still needs approval).
 */
export async function resolveFlag(
  store: Store,
  deps: Deps,
  input: ResolveInput,
  actor: string,
): Promise<{ status: string; newDecisionId: string | null }> {
  const flag = await store.getFlag(input.itemType, input.itemId, input.decisionId);
  if (!flag) throw new UserError('NOT_FOUND', 'No flag for this decision on this item');
  const status = applyResolution(flag.status, input.action);
  if (status === null)
    throw new UserError('CONFLICT', `A ${flag.status.replace('_', ' ')} flag can't be changed that way`);

  const now = deps.now();
  const ok = await store.putFlag({ ...flag, status, updatedAt: now }, flag);
  if (!ok)
    throw new UserError('CONFLICT', 'This flag changed while you were looking at it. Reload and try again.');

  let newDecisionId: string | null = null;
  if (input.action === 'override' && input.proposeSupersedingDecision) {
    const old = await store.getDecision(input.decisionId);
    if (old) {
      const draft: Decision = {
        ...old,
        id: deps.newId(),
        revision: 0,
        status: 'draft',
        title: `Revisit: ${old.title}`.slice(0, 200),
        rationale: `Proposed after an override on ${flag.itemKey}: ${input.reason}`.slice(0, 2000),
        sourceType: 'manual',
        sourceRef: `override:${input.itemId}:${input.decisionId}:${now}`,
        sourceUrl: `/browse/${flag.itemKey}`,
        sourceExcerpt: '',
        supersedesId: old.id,
        createdBy: actor,
        deciders: [actor],
        approvedBy: null,
        approvedAt: null,
        updatedAt: new Date(now).toISOString(),
      };
      if (await store.insertDecision(draft)) newDecisionId = draft.id;
    }
  }

  await store.insertResolution({
    id: deps.newId(),
    itemType: input.itemType,
    itemId: input.itemId,
    decisionId: input.decisionId,
    decisionRev: flag.decisionRev,
    action: input.action,
    reason: input.reason,
    actorAccountId: actor,
    newDecisionId,
    createdAt: now,
  });
  return { status, newDecisionId };
}
