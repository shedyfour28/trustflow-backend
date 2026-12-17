import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_KEY = 'idempotent';

/**
 * Marks a controller method as idempotent. When present, the
 * IdempotencyKeyInterceptor will cache the handler's response keyed by
 * (endpoint, Idempotency-Key header) and replay it on retries with
 * the same key.
 */
export const Idempotent = () => SetMetadata(IDEMPOTENT_KEY, true);

/** Validates that an idempotency identifier is non-empty before the first write (#1187). */
export function assertNonEmptyIdempotencyIdentifier(identifier: unknown): string {
  if (typeof identifier !== 'string' || identifier.trim().length === 0) {
    throw new Error('Idempotency identifier must be a non-empty string');
  }
  return identifier.trim();
}
