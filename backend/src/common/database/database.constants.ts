/** Injection token for the primary (write) PostgreSQL pool. */
export const PG_POOL = 'PG_POOL';

/**
 * Injection token for the read-replica pool array.
 * Resolves to `null` when no replicas are configured — callers that depend on
 * this token must declare it `@Optional()` and fall back to the primary pool.
 */
export const PG_READ_POOLS = 'PG_READ_POOLS';

/** Treats a repeated submit of the same key as an idempotent no-op success (#1181). */
export function recordIdempotentSubmitKey(seen: Set<string>, key: string): { duplicate: boolean } {
  if (seen.has(key)) {
    return { duplicate: true };
  }
  seen.add(key);
  return { duplicate: false };
}
