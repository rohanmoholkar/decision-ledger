import type {
  ApprovedDecision,
  Decision,
  DecisionStatus,
  Evaluation,
  FlagRecord,
  Hit,
  ItemType,
  ResolutionAction,
} from '../domain/types';

export interface StoredFlag extends FlagRecord {
  itemType: ItemType;
  itemId: string;
  itemKey: string;
  decisionId: string;
  lastEvalKey: string;
  updatedAt: number;
}

export interface Resolution {
  id: string;
  itemType: ItemType;
  itemId: string;
  decisionId: string;
  decisionRev: number;
  action: ResolutionAction;
  reason: string;
  actorAccountId: string;
  newDecisionId: string | null;
  createdAt: number;
}

export interface AuditEntry {
  id: string;
  decisionId: string;
  revision: number;
  action: 'create' | 'edit' | 'approve' | 'revoke' | 'supersede';
  actorAccountId: string;
  note: string;
  createdAt: number;
}

/**
 * Persistence boundary. Every write that can race is conditional and reports whether it applied.
 * Implemented by SqlStore (Forge SQL) and MemoryStore (tests).
 */
export interface Store {
  listDecisions(status: DecisionStatus | 'all', limit: number): Promise<Decision[]>;
  getDecision(id: string): Promise<Decision | undefined>;
  listApproved(): Promise<ApprovedDecision[]>;
  /** False if a decision with the same (sourceType, sourceRef) already exists. */
  insertDecision(d: Decision): Promise<boolean>;
  /** Applies only if the stored revision and status still match. */
  updateDecision(d: Decision, expectedRevision: number, expectedStatus: DecisionStatus): Promise<boolean>;
  /** False if this evaluation key was already recorded (duplicate event). */
  insertEvaluation(itemType: ItemType, itemId: string, ev: Evaluation, now: number): Promise<boolean>;
  getEvaluationHits(evalKey: string): Promise<Hit[]>;
  getFlag(itemType: ItemType, itemId: string, decisionId: string): Promise<StoredFlag | undefined>;
  listFlagsForItem(itemType: ItemType, itemId: string): Promise<StoredFlag[]>;
  /** Insert (prev undefined) or update only if the row still equals prev. */
  putFlag(next: StoredFlag, prev: StoredFlag | undefined): Promise<boolean>;
  insertResolution(r: Resolution): Promise<void>;
  listResolutionsForItem(itemType: ItemType, itemId: string, limit: number): Promise<Resolution[]>;
  insertAudit(a: AuditEntry): Promise<void>;
  countOpenFlagsByDecision(): Promise<Record<string, number>>;
  /** Unresolved flags (open or acknowledged) across all items, most recently updated first. */
  listUnresolvedFlags(limit: number): Promise<StoredFlag[]>;
  /** Flags raised by one decision that are not cleared, most recently updated first. */
  listFlagsForDecision(decisionId: string, limit: number): Promise<StoredFlag[]>;
  /** Every stored account id occurrence with the time it was stored (personal data reporting). */
  listStoredAccounts(limit: number): Promise<{ accountId: string; since: number }[]>;
  /** Replace an account id everywhere it is stored (closed account). Returns the number of rows changed. */
  eraseAccount(accountId: string, replacement: string): Promise<number>;
}
