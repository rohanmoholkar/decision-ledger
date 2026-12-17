import type { DecisionScope, WorkItem } from './types';

const lower = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase()).filter((x) => x !== ''));

/**
 * Is this work item covered by the decision's scope?
 * Projects are required (empty list = not enforced in Jira: fail closed). Label and component filters
 * are optional; within a filter any value matches (OR), across filters all must match (AND).
 */
export function isInScope(
  scope: DecisionScope,
  item: Pick<WorkItem, 'projectKey' | 'labels' | 'components'>,
): boolean {
  const projects = lower(scope.jiraProjects);
  if (projects.size === 0) return false;
  if (!projects.has('*') && !projects.has(item.projectKey.toLowerCase())) return false;

  const labels = lower(scope.labels);
  if (labels.size > 0 && !item.labels.some((l) => labels.has(l.toLowerCase()))) return false;

  const components = lower(scope.components);
  if (components.size > 0 && !item.components.some((c) => components.has(c.toLowerCase()))) return false;

  return true;
}
