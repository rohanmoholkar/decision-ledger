import { randomUUID } from 'node:crypto';

/** Injected so services are deterministic under test. */
export interface Deps {
  now(): number;
  newId(): string;
}

export const realDeps: Deps = { now: () => Date.now(), newId: () => randomUUID() };

/** Errors safe to show to the user. Anything else is logged and shown as a generic failure. */
export class UserError extends Error {
  constructor(
    public readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' | 'INVALID',
    message: string,
  ) {
    super(message);
    this.name = 'UserError';
  }
}
