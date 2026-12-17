import { z } from 'zod';
import { UserError } from '../services/deps';
import { accountId } from '../domain/schemas';

export type Result<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** Resolver context is untyped (`any`) upstream: validate the parts we rely on. */
const contextSchema = z.object({
  accountId,
  cloudId: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,64}$/)
    .optional(),
  extension: z
    .object({
      issue: z.object({ id: z.coerce.string().regex(/^\d+$/), key: z.string() }).optional(),
      project: z.object({ key: z.string(), id: z.coerce.string().regex(/^\d+$/).optional() }).optional(),
    })
    .loose()
    .optional(),
});
export type ResolverContext = z.infer<typeof contextSchema>;

export function parseContext(raw: unknown): ResolverContext {
  const c = contextSchema.safeParse(raw);
  if (!c.success) throw new UserError('FORBIDDEN', 'Sign in to use Decision Ledger');
  return c.data;
}

export function requireIssue(ctx: ResolverContext): { id: string; key: string } {
  const issue = ctx.extension?.issue;
  if (!issue) throw new UserError('INVALID', 'This view must be opened on an issue');
  return issue;
}

/** Wrap a resolver: typed result envelope, safe error messages, nothing internal leaks to the UI. */
export async function safely<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: { code: e.code, message: e.message } };
    if (e instanceof z.ZodError) {
      const first = e.issues[0];
      return {
        ok: false,
        error: {
          code: 'INVALID',
          message: first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Invalid input',
        },
      };
    }
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : 'unknown';
    const code = typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : '';
    console.error('resolver failed', detail, code);
    return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } };
  }
}
