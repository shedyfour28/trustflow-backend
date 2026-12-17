import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { config } from '../config/env.config';

const BEARER_PREFIX = 'Bearer ';

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Guards `GET /metrics` with a bearer token (`METRICS_AUTH_TOKEN`), separate from the
 * user-facing JWT auth, so a Prometheus scraper can authenticate without a wallet signature.
 *
 * `METRICS_AUTH_TOKEN` is required in production (enforced in env.config.ts), so production
 * always denies without it. Outside production the endpoint stays open when unset, for local
 * scraping convenience.
 */
@Injectable()
export class MetricsGuard implements CanActivate {
  private readonly logger = new SanitizedLogger(MetricsGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const token = config.METRICS_AUTH_TOKEN;
    if (!token) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers?.authorization;

    if (
      header &&
      header.startsWith(BEARER_PREFIX) &&
      safeEqual(header.slice(BEARER_PREFIX.length), token)
    ) {
      return true;
    }

    this.logger.warn('Rejected unauthenticated /metrics request');
    throw new UnauthorizedException('Metrics access requires a valid bearer token');
  }
}
