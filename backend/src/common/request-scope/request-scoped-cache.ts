import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';

/**
 * Per-request memoization for idempotent read calls that may be invoked more than once
 * while handling the same request — e.g. a Soroban simulation run once to validate
 * on-chain state and again to build a transaction from it (#902). Scoped via
 * `AsyncLocalStorage` so concurrent requests never share a cache entry, and a request
 * outside the async context it establishes falls back to uncached, uncoordinated calls
 * rather than throwing.
 */
@Injectable()
export class RequestScopedCache {
  private readonly storage = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

  /** Run `fn` inside a fresh, empty cache context — call once per request. */
  run<T>(fn: () => T): T {
    return this.storage.run(new Map(), fn);
  }

  /**
   * Returns the cached result for `key` within the current request if a call is already
   * pending or settled; otherwise invokes `factory`, caches its promise, and returns it.
   * A rejected call is evicted immediately so a transient failure doesn't poison the rest
   * of the request — the next caller (or the retry/failover logic inside `factory` itself)
   * gets a fresh attempt instead of replaying the same error.
   */
  async memoize<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const store = this.storage.getStore();
    if (!store) {
      return factory();
    }

    const cached = store.get(key);
    if (cached) {
      return cached as Promise<T>;
    }

    const pending = factory().catch((error: unknown) => {
      store.delete(key);
      throw error;
    });
    store.set(key, pending);
    return pending;
  }
}
