import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { MetricsService } from './metrics.service';

/**
 * Closes #887: `GET /health`'s own documented contract ("Returns 503 if down or degraded")
 * was only honored for `status: 'down'` — a single failing dependency (e.g. Redis) reported
 * `status: 'degraded'` in the body but still returned HTTP 200, so a naive status-code-only
 * monitor (or a load balancer health check) never saw the failure.
 */
describe('HealthController#getHealth', () => {
  function buildController(check: () => Promise<import('./health.service').HealthStatus>) {
    const health = { check } as unknown as HealthService;
    const metrics = {} as MetricsService;
    return new HealthController(health, metrics);
  }

  it('returns the result when every check passes', async () => {
    const result = {
      status: 'ok' as const,
      checks: { api: true },
      uptime: 0,
    };
    const controller = buildController(() => Promise.resolve(result));

    await expect(controller.getHealth()).resolves.toBe(result);
  });

  it('throws 503 when status is degraded (e.g. Redis unreachable)', async () => {
    const result = {
      status: 'degraded' as const,
      checks: { api: true, redis: false },
      uptime: 0,
    };
    const controller = buildController(() => Promise.resolve(result));

    await expect(controller.getHealth()).rejects.toThrow(ServiceUnavailableException);
  });

  it('throws 503 when status is down', async () => {
    const result = {
      status: 'down' as const,
      checks: { api: true, redis: false, database: false },
      uptime: 0,
    };
    const controller = buildController(() => Promise.resolve(result));

    await expect(controller.getHealth()).rejects.toThrow(ServiceUnavailableException);
  });
});
