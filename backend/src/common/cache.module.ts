import { Module, Global } from '@nestjs/common';
import { CacheService } from './cache.service';

@Global()
@Module({
  providers: [CacheService],
  exports: [CacheService],
})
export class CacheModule {}

/** Typed error raised when a downstream cache call exceeds its timeout (#1179). */
export class CacheTimeoutError extends Error {
  readonly code = 'CACHE_TIMEOUT';
  constructor(operation: string, timeoutMs: number) {
    super(`Cache operation "${operation}" timed out after ${timeoutMs}ms`);
    this.name = 'CacheTimeoutError';
  }
}
