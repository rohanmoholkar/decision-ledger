/**
 * Server-side permission checks, always as the calling user, always failing closed.
 * See ARCHITECTURE.md §6 and DECISIONS.md D-07.
 */
import api, { getAppContext, route } from '@forge/api';
import { myPermissionsSchema } from '../domain/schemas';

export const APPROVE_PERMISSION_KEY = 'approve-decisions';

/** Full key of our custom project permission: ari:cloud:ecosystem::extension/{appId}/{envId}/static/{key}. */
export function customPermissionKey(): string {
  const ctx = getAppContext();
  return `ari:cloud:ecosystem::extension/${ctx.appAri.appId}/${ctx.environmentAri.environmentId}/static/${APPROVE_PERMISSION_KEY}`;
}

async function have(query: Record<string, string>, permission: string): Promise<boolean> {
  try {
    const params = new URLSearchParams({ ...query, permissions: permission });
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/mypermissions?${params}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      const kind = permission.startsWith('ari:') ? 'custom' : permission;
      console.warn(`permission check refused (denying): ${kind} -> HTTP ${String(res.status)}`);
      return false;
    }
    const parsed = myPermissionsSchema.safeParse(await res.json());
    if (!parsed.success) console.warn('permission check: unexpected response shape (denying)');
    return parsed.success && parsed.data.permissions[permission]?.havePermission === true;
  } catch (e) {
    console.warn('permission check failed (denying)', e instanceof Error ? e.message : 'unknown');
    return false;
  }
}

/** Approve/edit/revoke: the custom permission OR project admin, on EVERY project in scope. `*` needs Jira admin. */
export async function canApproveForProjects(projectKeys: string[]): Promise<boolean> {
  if (projectKeys.length === 0) return false;
  if (projectKeys.includes('*')) return have({}, 'ADMINISTER');
  const custom = customPermissionKey();
  const checks = await Promise.all(
    projectKeys.map(
      async (projectKey) =>
        (await have({ projectKey }, custom)) || have({ projectKey }, 'ADMINISTER_PROJECTS'),
    ),
  );
  return checks.every(Boolean);
}

export async function canEditIssue(issueId: string): Promise<boolean> {
  return have({ issueId }, 'EDIT_ISSUES');
}

export async function canBrowseProject(projectKey: string): Promise<boolean> {
  return have({ projectKey }, 'BROWSE_PROJECTS');
}
