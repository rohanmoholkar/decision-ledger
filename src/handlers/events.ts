/**
 * Product event triggers (manifest `trigger`, filter ignoreSelf). Bounded: one issue fetch, one SQL read of
 * approved decisions, in-memory matching. Never blocks the user: Jira has already saved the issue.
 */
import { InvocationError, InvocationErrorCode } from '@forge/events';
import { commentEventSchema, issueEventSchema } from '../domain/schemas';
import { getCommentText, issueIsRestricted, getIssue, JiraHttpError } from '../jira/client';
import { captureFromJiraComment } from '../services/decisions';
import { realDeps } from '../services/deps';
import { evaluateAndRecord } from '../services/evaluation';
import { SqlStore } from '../storage/sqlStore';

const store = new SqlStore();

function retryable(e: unknown): InvocationError | undefined {
  if (e instanceof JiraHttpError && (e.status === 429 || e.status >= 500)) {
    return new InvocationError({
      retryAfter: 30,
      retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED,
    });
  }
  return undefined;
}

export async function onIssueChanged(event: unknown): Promise<InvocationError | undefined> {
  const parsed = issueEventSchema.safeParse(event);
  if (!parsed.success) {
    console.warn('ignored malformed issue event');
    return undefined;
  }
  try {
    const item = await getIssue('app', parsed.data.issue.id);
    if (!item) return undefined;
    const s = await evaluateAndRecord(store, realDeps, item);
    console.info(
      `evaluated ${item.key}: ${s.evaluated} decisions, ${s.duplicates} duplicate, ${s.flagsChanged} flag changes`,
    );
    return undefined;
  } catch (e) {
    const retry = retryable(e);
    if (!retry) console.error('issue evaluation failed', e instanceof Error ? e.message : 'unknown');
    return retry;
  }
}

export async function onIssueCommented(event: unknown): Promise<InvocationError | undefined> {
  const parsed = commentEventSchema.safeParse(event);
  if (!parsed.success) {
    console.warn('ignored malformed comment event');
    return undefined;
  }
  const { issue, comment } = parsed.data;
  try {
    const c = await getCommentText('app', issue.id, comment.id);
    if (!c || !/^\s*(?:[-*•]\s*)?decision\s*:/im.test(c.text)) return undefined;
    // Never capture from text not everyone in the project can see: drafts are listed project-wide.
    if (c.restricted || (await issueIsRestricted('app', issue.id))) {
      console.info('skipped decision capture: restricted comment or issue security level');
      return undefined;
    }
    const item = await getIssue('app', issue.id);
    if (!item) return undefined;
    const ids = await captureFromJiraComment(store, realDeps, {
      issueId: item.id,
      issueKey: item.key,
      projectKey: item.projectKey,
      commentId: comment.id,
      text: c.text,
      authorAccountId: c.authorAccountId ?? parsed.data.atlassianId ?? 'unknown',
    });
    console.info(`captured ${ids.length} draft decision(s) from ${item.key}`);
    return undefined;
  } catch (e) {
    const retry = retryable(e);
    if (!retry) console.error('comment capture failed', e instanceof Error ? e.message : 'unknown');
    return retry;
  }
}
