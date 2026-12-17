import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { RequestScopedCache } from './request-scoped-cache';

/** Opens a fresh `RequestScopedCache` context for every request's full middleware/handler chain. */
@Injectable()
export class RequestScopedCacheMiddleware implements NestMiddleware {
  constructor(private readonly cache: RequestScopedCache) {}

  use(req: Request, res: Response, next: NextFunction): void {
    this.cache.run(() => next());
  }
}
