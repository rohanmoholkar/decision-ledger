/** In-memory Store with the same uniqueness and conditional-write semantics as the SQL schema. */
import type { ApprovedDecision, Decision, DecisionStatus, Evaluation, ItemType } from '../src/domain/types';
import type { AuditEntry, Resolution, Store, StoredFlag } from '../src/storage/store';
import type { Deps } from '../src/services/deps';

const clone = <T>(x: T): T => structuredClone(x);

export class MemoryStore implements Store {
  decisions = new Map<string, Decision>();
  evaluations = new Map<string, Evaluation>();
  flags = new Map<string, StoredFlag>();
  resolutions: Resolution[] = [];
  audit: AuditEntry[] = [];
  /** Hook to simulate a concurrent writer between read and conditional write. */
  beforePutFlag?: () => void;

  private fk = (t: ItemType, i: string, d: string) => `${t}|${i}|${d}`;

  async listDecisions(status: DecisionStatus | 'all', limit: number) {
    return [...this.decisions.values()]
      .filter((d) => status === 'all' || d.status === status)
      .slice(0, limit)
      .map(clone);
  }
  async getDecision(id: string) {
    const d = this.decisions.get(id);
    return d ? clone(d) : undefined;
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
  async insertDecision(d: Decision) {
    for (const x of this.decisions.values())
      if (x.sourceType === d.sourceType && x.sourceRef === d.sourceRef) return false;
    if (this.decisions.has(d.id)) return false;
    this.decisions.set(d.id, clone(d));
    return true;
  }
  async updateDecision(d: Decision, expectedRevision: number, expectedStatus: DecisionStatus) {
    const cur = this.decisions.get(d.id);
    if (!cur || cur.revision !== expectedRevision || cur.status !== expectedStatus) return false;
    this.decisions.set(d.id, clone(d));
    return true;
  }
  async insertEvaluation(_t: ItemType, _i: string, ev: Evaluation) {
    if (this.evaluations.has(ev.key)) return false;
    this.evaluations.set(ev.key, clone(ev));
    return true;
  }
  async getEvaluationHits(key: string) {
    return clone(this.evaluations.get(key)?.hits ?? []);
  }
  async getFlag(t: ItemType, i: string, d: string) {
    const f = this.flags.get(this.fk(t, i, d));
    return f ? clone(f) : undefined;
  }
  async listFlagsForItem(t: ItemType, i: string) {
    return [...this.flags.values()].filter((f) => f.itemType === t && f.itemId === i).map(clone);
  }
  async putFlag(next: StoredFlag, prev: StoredFlag | undefined) {
    this.beforePutFlag?.();
    const k = this.fk(next.itemType, next.itemId, next.decisionId);
    const cur = this.flags.get(k);
    if (prev === undefined) {
      if (cur) return false;
    } else if (
      !cur ||
      cur.status !== prev.status ||
      cur.decisionRev !== prev.decisionRev ||
      cur.contentHash !== prev.contentHash
    ) {
      return false;
    }
    this.flags.set(k, clone(next));
    return true;
  }
  async insertResolution(r: Resolution) {
    this.resolutions.push(clone(r));
  }
  async listResolutionsForItem(t: ItemType, i: string, limit: number) {
    return this.resolutions
      .filter((r) => r.itemType === t && r.itemId === i)
      .slice(-limit)
      .reverse();
  }
  async insertAudit(a: AuditEntry) {
    this.audit.push(clone(a));
  }
  async countOpenFlagsByDecision() {
    const out: Record<string, number> = {};
    for (const f of this.flags.values())
      if (f.status === 'open') out[f.decisionId] = (out[f.decisionId] ?? 0) + 1;
    return out;
  }
  async listUnresolvedFlags(limit: number) {
    return [...this.flags.values()]
      .filter((f) => f.status === 'open' || f.status === 'acknowledged')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map(clone);
  }
  async listStoredAccounts(limit: number) {
    const out: { accountId: string; since: number }[] = [];
    for (const d of this.decisions.values()) {
      const since = Date.parse(d.updatedAt);
      out.push({ accountId: d.createdBy, since });
      if (d.approvedBy) out.push({ accountId: d.approvedBy, since });
      for (const a of d.deciders) out.push({ accountId: a, since });
    }
    for (const r of this.resolutions) out.push({ accountId: r.actorAccountId, since: r.createdAt });
    for (const a of this.audit) out.push({ accountId: a.actorAccountId, since: a.createdAt });
    return out.slice(0, limit);
  }
  async eraseAccount(accountId: string, replacement: string) {
    let n = 0;
    for (const d of this.decisions.values()) {
      const before = JSON.stringify(d);
      if (d.createdBy === accountId) d.createdBy = replacement;
      if (d.approvedBy === accountId) d.approvedBy = replacement;
      d.deciders = d.deciders.filter((a) => a !== accountId);
      if (JSON.stringify(d) !== before) n += 1;
    }
    for (const r of this.resolutions)
      if (r.actorAccountId === accountId) {
        r.actorAccountId = replacement;
        n += 1;
      }
    for (const a of this.audit)
      if (a.actorAccountId === accountId) {
        a.actorAccountId = replacement;
        n += 1;
      }
    return n;
  }
  async listFlagsForDecision(decisionId: string, limit: number) {
    return [...this.flags.values()]
      .filter((f) => f.decisionId === decisionId && f.status !== 'cleared')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map(clone);
  }
}

export function testDeps(start = 1_700_000_000_000): Deps {
  let t = start;
  let n = 0;
  return {
    now: () => (t += 1000),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
}
