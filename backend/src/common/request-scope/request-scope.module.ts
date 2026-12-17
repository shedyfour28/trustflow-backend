import { Global, Module } from '@nestjs/common';
import { RequestScopedCache } from './request-scoped-cache';
import { RequestScopedCacheMiddleware } from './request-scoped-cache.middleware';

/**
 * Provides `RequestScopedCache` globally so any module can inject it to de-duplicate
 * repeated idempotent reads (e.g. Soroban simulations) within a single request (#902).
 */
@Global()
@Module({
  providers: [RequestScopedCache, RequestScopedCacheMiddleware],
  exports: [RequestScopedCache, RequestScopedCacheMiddleware],
})
export class RequestScopeModule {}
