/**
 * Decision impact: where an approved decision is being felt.
 * Pure helpers; the resolver supplies flags (ours), issues re-read as the viewer, and Teamwork Graph data.
 * Anything the viewer cannot see is dropped here, never counted.
 */
import type { EvaluationResult, FlagStatus } from '../domain/types';
import type { StoredFlag } from '../storage/store';
import type { GraphTeam, Probe, RelatedWorkItem } from '../twg/graph';

export type ImpactStatus = Exclude<FlagStatus, 'cleared'>;
export const IMPACT_STATUSES: readonly ImpactStatus[] = [
  'open',
  'acknowledged',
  'overridden',
  'false_positive',
];

export interface ImpactWorkItem {
  key: string;
  summary: string;
  status: ImpactStatus;
  result: EvaluationResult;
  updatedAt: number;
}

export interface RecentWorkItem extends RelatedWorkItem {
  /** This decision's flag on the item, or null when it has none. */
  flag: ImpactStatus | null;
}

export interface ImpactSpace {
  projectKey: string;
  projectName: string;
  teams: Probe<GraphTeam[]>;
  recent: Probe<RecentWorkItem[]>;
}

export interface DecisionImpact {
  counts: Record<ImpactStatus, number>;
  work: ImpactWorkItem[];
  /** True when there were more flags than were checked; the counts cover the checked ones only. */
  truncated: boolean;
  /** The decision applies to every project, so no per-space view is shown. */
  allProjects: boolean;
  spaces: ImpactSpace[];
}

const isImpactStatus = (s: FlagStatus): s is ImpactStatus => s !== 'cleared';

/**
 * Joins flags with the issues the viewer can see. `issues[i]` belongs to `flags[i]`;
 * undefined means the viewer cannot open that issue, so the flag is dropped.
 */
export function visibleWork(
  flags: readonly StoredFlag[],
  issues: readonly ({ key: string; summary: string } | undefined)[],
): ImpactWorkItem[] {
  const out: ImpactWorkItem[] = [];
  flags.forEach((f, i) => {
    const issue = issues[i];
    if (issue === undefined || !isImpactStatus(f.status)) return;
    out.push({
      key: issue.key,
      summary: issue.summary.slice(0, 200),
      status: f.status,
      result: f.result,
      updatedAt: f.updatedAt,
    });
  });
  return out;
}

export function countByStatus(items: readonly { status: ImpactStatus }[]): Record<ImpactStatus, number> {
  const counts: Record<ImpactStatus, number> = { open: 0, acknowledged: 0, overridden: 0, false_positive: 0 };
  for (const it of items) counts[it.status] += 1;
  return counts;
}

/** Marks graph work items (already permission-filtered for the viewer) with this decision's flag. */
export function annotateRecent(
  items: readonly RelatedWorkItem[],
  flags: readonly StoredFlag[],
): RecentWorkItem[] {
  const byKey = new Map<string, ImpactStatus>();
  for (const f of flags) if (isImpactStatus(f.status)) byKey.set(f.itemKey.toUpperCase(), f.status);
  return items.map((it) => ({ ...it, flag: byKey.get(it.key.toUpperCase()) ?? null }));
}
