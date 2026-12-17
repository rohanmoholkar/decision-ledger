import { invoke } from '@forge/bridge';

export type Result<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

const isResult = (x: unknown): x is Result<unknown> => typeof x === 'object' && x !== null && 'ok' in x;

/** Call a resolver function; network or platform failures become a friendly error result. */
export async function call<T>(fn: string, payload?: Record<string, unknown>): Promise<Result<T>> {
  try {
    const raw: unknown = await invoke<Result<T>>(fn, payload);
    // invoke may wrap the body with metadata ({ body, metadata }) when rate-limit metadata is requested.
    const body = isResult(raw)
      ? raw
      : typeof raw === 'object' && raw !== null && 'body' in raw
        ? raw.body
        : raw;
    if (isResult(body)) return body as Result<T>;
    return { ok: false, error: { code: 'INTERNAL', message: 'Unexpected response from Decision Ledger.' } };
  } catch {
    return {
      ok: false,
      error: { code: 'NETWORK', message: 'Could not reach Decision Ledger. Please try again.' },
    };
  }
}

/** UI Kit change events are serialised; value is optional and untyped. */
export const valueOf = (e: { target: { value?: unknown } }): string =>
  typeof e.target.value === 'string' ? e.target.value : '';
