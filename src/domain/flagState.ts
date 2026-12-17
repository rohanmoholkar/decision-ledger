import type { EvaluationResult, FlagRecord, FlagStatus, ResolutionAction } from './types';

interface EvalInput {
  result: EvaluationResult;
  decisionRev: number;
  contentHash: string;
}

/**
 * Decide the flag for (item, decision) after a new evaluation. Returns undefined when no flag is needed.
 * Pure and idempotent: the same evaluation applied twice gives the same flag.
 */
export function nextFlag(prev: FlagRecord | undefined, ev: EvalInput): FlagRecord | undefined {
  if (prev && prev.decisionRev === ev.decisionRev && prev.contentHash === ev.contentHash) return prev;

  const base = { decisionRev: ev.decisionRev, contentHash: ev.contentHash, result: ev.result };

  if (ev.result === 'NO_CONFLICT') {
    return prev ? { ...base, status: 'cleared' } : undefined;
  }
  if (!prev || prev.status === 'cleared' || prev.decisionRev !== ev.decisionRev) {
    return { ...base, status: 'open' };
  }
  // Same decision revision, the work changed and still conflicts.
  if (prev.status === 'false_positive' || prev.status === 'overridden')
    return { ...base, status: prev.status };
  return { ...base, status: 'open' };
}

const TRANSITIONS: Record<FlagStatus, Partial<Record<ResolutionAction, FlagStatus>>> = {
  open: { acknowledge: 'acknowledged', override: 'overridden', false_positive: 'false_positive' },
  acknowledged: { acknowledge: 'acknowledged', override: 'overridden', false_positive: 'false_positive' },
  overridden: {},
  false_positive: {},
  cleared: {},
};

/** New status after a human resolution, or null if that action is not allowed from this status. */
export function applyResolution(status: FlagStatus, action: ResolutionAction): FlagStatus | null {
  return TRANSITIONS[status][action] ?? null;
}
