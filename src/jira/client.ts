/** Thin Jira REST wrapper. Every response is validated with Zod before use. */
import api, { route } from '@forge/api';
import { adfToText } from '../domain/adf';
import {
  jiraCommentSchema,
  jiraIssueSchema,
  jiraIssueSecuritySchema,
  jiraSearchSchema,
} from '../domain/schemas';
import type { WorkItem } from '../domain/types';
import { z } from 'zod';

export type Actor = 'app' | 'user';
const requester = (who: Actor) => (who === 'user' ? api.asUser() : api.asApp());

export const ISSUE_FIELDS = ['summary', 'description', 'labels', 'components', 'project'];

export class JiraHttpError extends Error {
  constructor(public readonly status: number) {
    super(`Jira responded ${status}`);
    this.name = 'JiraHttpError';
  }
}

export function toWorkItem(raw: z.infer<typeof jiraIssueSchema>): WorkItem {
  return {
    type: 'jira_issue',
    id: raw.id,
    key: raw.key,
    projectKey: raw.fields.project.key,
    summary: raw.fields.summary ?? '',
    text: adfToText(raw.fields.description),
    labels: raw.fields.labels ?? [],
    components: (raw.fields.components ?? []).map((c) => c.name),
  };
}

/** Returns undefined on 403/404 (not visible to this actor) so callers can fail closed. */
export async function getIssue(who: Actor, idOrKey: string): Promise<WorkItem | undefined> {
  const res = await requester(who).requestJira(
    route`/rest/api/3/issue/${idOrKey}?fields=${ISSUE_FIELDS.join(',')}`,
    { headers: { Accept: 'application/json' } },
  );
  if (res.status === 403 || res.status === 404 || res.status === 401) return undefined;
  if (!res.ok) throw new JiraHttpError(res.status);
  return toWorkItem(jiraIssueSchema.parse(await res.json()));
}

const parentSchema = z.object({
  fields: z
    .object({
      parent: z
        .object({
          id: z.coerce.string(),
          key: z.string(),
          fields: z.object({ summary: z.string().nullish() }).loose().nullish(),
        })
        .loose()
        .nullish(),
    })
    .loose(),
});

/** The parent work item (epic or parent task) of an issue, as this actor sees it; undefined if none or not visible. */
export async function getParent(
  who: Actor,
  issueId: string,
): Promise<{ id: string; key: string; summary: string } | undefined> {
  const res = await requester(who).requestJira(route`/rest/api/3/issue/${issueId}?fields=parent`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 403 || res.status === 404 || res.status === 401) return undefined;
  if (!res.ok) throw new JiraHttpError(res.status);
  const parsed = parentSchema.safeParse(await res.json());
  const p = parsed.success ? parsed.data.fields.parent : undefined;
  if (!p) return undefined;
  return { id: p.id, key: p.key, summary: p.fields?.summary ?? '' };
}

/** True when the issue has an issue security level (only some people can see it). Unknown counts as restricted. */
export async function issueIsRestricted(who: Actor, issueId: string): Promise<boolean> {
  const res = await requester(who).requestJira(route`/rest/api/3/issue/${issueId}?fields=security`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return true;
  const parsed = jiraIssueSecuritySchema.safeParse(await res.json());
  return (
    !parsed.success || (parsed.data.fields.security !== undefined && parsed.data.fields.security !== null)
  );
}

const projectSchema = z.object({ id: z.string(), key: z.string(), name: z.string() }).loose();

/** A project the caller can browse, or undefined (404/403/401 mean "not visible"). */
export async function getProject(
  who: Actor,
  key: string,
): Promise<{ id: string; key: string; name: string } | undefined> {
  const res = await requester(who).requestJira(route`/rest/api/3/project/${key}`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 403 || res.status === 404 || res.status === 401) return undefined;
  if (!res.ok) throw new JiraHttpError(res.status);
  const p = projectSchema.parse(await res.json());
  return { id: p.id, key: p.key, name: p.name };
}

export async function getCommentText(
  who: Actor,
  issueId: string,
  commentId: string,
): Promise<{ text: string; authorAccountId: string | undefined; restricted: boolean } | undefined> {
  const res = await requester(who).requestJira(route`/rest/api/3/issue/${issueId}/comment/${commentId}`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 403 || res.status === 404 || res.status === 401) return undefined;
  if (!res.ok) throw new JiraHttpError(res.status);
  const c = jiraCommentSchema.parse(await res.json());
  return {
    text: adfToText(c.body),
    authorAccountId: c.author?.accountId,
    restricted: c.visibility !== undefined && c.visibility !== null,
  };
}

/** One bounded page of a JQL search (enhanced search endpoint, token pagination). */
export async function searchIssuesPage(
  jql: string,
  nextPageToken: string | undefined,
  maxResults = 50,
  who: Actor = 'app',
): Promise<{ items: WorkItem[]; nextPageToken: string | undefined }> {
  const res = await requester(who).requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql,
      fields: ISSUE_FIELDS,
      maxResults,
      ...(nextPageToken ? { nextPageToken } : {}),
    }),
  });
  if (!res.ok) throw new JiraHttpError(res.status);
  const body = jiraSearchSchema.parse(await res.json());
  return { items: body.issues.map(toWorkItem), nextPageToken: body.nextPageToken ?? undefined };
}

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** JQL for a decision's scope. Inputs are already Zod-validated; values are still quoted and escaped. */
export function scopeToJql(scope: {
  jiraProjects: string[];
  labels: string[];
  components: string[];
}): string {
  const parts: string[] = [];
  if (!scope.jiraProjects.includes('*'))
    parts.push(`project in (${scope.jiraProjects.map(quote).join(', ')})`);
  if (scope.labels.length) parts.push(`labels in (${scope.labels.map(quote).join(', ')})`);
  if (scope.components.length) parts.push(`component in (${scope.components.map(quote).join(', ')})`);
  if (parts.length === 0) parts.push('created >= -3650d');
  return `${parts.join(' AND ')} ORDER BY updated DESC`;
}
