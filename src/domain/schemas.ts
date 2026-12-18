/** Zod schemas for every external input: resolver payloads, event payloads, queue bodies, DB rows. */
import { z } from 'zod';

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const list = (max: number, item: z.ZodString) => z.array(item).max(max);

export const projectKey = z.string().regex(/^(\*|[A-Za-z][A-Za-z0-9_]{0,9})$/, 'Invalid project key');
export const accountId = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/, 'Invalid account id');
export const decisionId = z.uuid();
const labelLike = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^\s"'\\]+$/, 'No spaces or quotes');
const componentName = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^"\\]+$/, 'No quotes');

export const scopeSchema = z.object({
  jiraProjects: list(50, projectKey),
  labels: list(50, labelLike),
  components: list(50, componentName),
  confluenceSpaces: list(50, z.string().regex(/^[A-Za-z0-9~_-]{1,255}$/)),
});

export const rulesSchema = z
  .object({
    contradictionPhrases: list(50, trimmed(1, 200)),
    aliases: z.record(trimmed(1, 100), z.array(trimmed(1, 100)).max(10)),
    subjectTerms: list(50, trimmed(1, 100)),
  })
  .refine((r) => Object.keys(r.aliases).length <= 50, 'At most 50 alias terms');

export const decisionEditSchema = z.object({
  id: decisionId.optional(),
  expectedRevision: z.number().int().min(0).optional(),
  title: trimmed(1, 200),
  statement: trimmed(1, 500),
  rationale: z.string().trim().max(2000),
  scope: scopeSchema,
  rules: rulesSchema,
  deciders: list(20, accountId),
  supersedesId: decisionId.nullable().optional(),
});
export type DecisionEdit = z.infer<typeof decisionEditSchema>;

export const approveSchema = z.object({ id: decisionId, expectedRevision: z.number().int().min(0) });
export const revokeSchema = approveSchema.extend({ reason: trimmed(1, 1000) });
export const getDecisionSchema = z.object({ id: decisionId });
export const listDecisionsSchema = z.object({
  status: z.enum(['draft', 'approved', 'superseded', 'revoked', 'all']).default('all'),
});
export const previewSchema = z.object({ text: z.string().max(20_000), rules: rulesSchema });

export const resolveSchema = z
  .object({
    decisionId,
    action: z.enum(['acknowledge', 'override', 'false_positive']),
    reason: z.string().trim().max(1000).default(''),
    proposeSupersedingDecision: z.boolean().default(false),
  })
  .refine((r) => r.action !== 'override' || r.reason.length >= 5, {
    error: 'An override needs a reason (at least 5 characters)',
    path: ['reason'],
  });

/** Product event payloads: we only trust the identifiers and refetch everything else. */
export const issueEventSchema = z.object({
  issue: z.object({ id: z.string().regex(/^\d+$/), key: z.string().min(1).max(64) }),
  atlassianId: z.string().optional(),
});
export const commentEventSchema = issueEventSchema.extend({
  comment: z.object({ id: z.string().regex(/^\d+$/) }),
});

export const backfillBodySchema = z.object({
  decisionId,
  revision: z.number().int().min(1),
  nextPageToken: z.string().max(2000).optional(),
  processed: z.number().int().min(0).default(0),
});
export type BackfillBody = z.infer<typeof backfillBodySchema>;

/** Jira REST responses (subset). */
export const jiraIssueSchema = z.object({
  id: z.string(),
  key: z.string(),
  fields: z.object({
    summary: z.string().nullish(),
    description: z.unknown().optional(),
    labels: z.array(z.string()).nullish(),
    components: z.array(z.object({ name: z.string() })).nullish(),
    project: z.object({ key: z.string() }),
  }),
});
export const jiraCommentSchema = z.object({
  id: z.string(),
  body: z.unknown(),
  author: z.object({ accountId: z.string() }).partial().optional(),
  /** Present when the comment is restricted to a role or group. */
  visibility: z.unknown().nullish(),
});
export const jiraIssueSecuritySchema = z.object({
  fields: z.object({ security: z.unknown().nullish() }).loose(),
});
export const jiraSearchSchema = z.object({
  issues: z.array(jiraIssueSchema),
  nextPageToken: z.string().nullish(),
});
export const myPermissionsSchema = z.object({
  permissions: z.record(z.string(), z.object({ havePermission: z.boolean() })),
});
