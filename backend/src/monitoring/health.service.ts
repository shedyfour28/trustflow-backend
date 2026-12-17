import { Inject, Injectable, Optional } from '@nestjs/common';
import { HealthCheckService, HealthIndicatorResult, HealthCheckResult } from '@nestjs/terminus';
import type { Redis } from 'ioredis';
import { DatabaseService } from '../common/database/database.service';
import { REDIS_CLIENT } from '../common/redis/redis.module';
import { DrainStateService } from '../common/shutdown/drain-state.service';
import { IngestionHealthService } from './ingestion-health.service';
import { StellarProtocolCompatibilityService } from './stellar-protocol-compatibility.service';
import { config } from '../config/env.config';

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'down';
  checks: Record<string, boolean>;
  details?: HealthCheckResult;
  uptime: number;
}

export interface LivenessProbe {
  status: 'up';
}

export interface ReadinessProbe {
  status: 'ok' | 'degraded' | 'down';
  checks: Record<string, boolean>;
  details?: HealthCheckResult;
}

@Injectable()
export class HealthService {
  private readonly startTime = Date.now();

  constructor(
    @Optional() private readonly database?: DatabaseService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis | null,
    @Optional() private readonly drainState?: DrainStateService,
    @Optional() private readonly health?: HealthCheckService,
    @Optional() private readonly ingestionHealth?: IngestionHealthService,
    @Optional() private readonly protocolCompatibility?: StellarProtocolCompatibilityService,
  ) { }

  async liveness(): Promise<LivenessProbe> {
    return { status: 'up' };
  }

  /**
   * Reports `down` as soon as a shutdown has begun, regardless of dependency health.
   *
   * This is the signal that removes the instance from the load balancer's rotation. Without
   * it, readiness keeps returning 200 until the process has already exited, so the balancer
   * keeps sending requests into a closing socket — which is how a deploy turns into a burst of
   * failed transactions.
   */
  async readiness(): Promise<ReadinessProbe> {
    if (this.drainState?.isDraining()) {
      return { status: 'down', checks: { draining: false } };
    }

    const checks = await this.runAllChecks();
    const healthDetails = await this.runTerminusHealthChecks();
    const failing = Object.values(checks).filter(v => !v).length;
    return {
      status: failing === 0 ? 'ok' : failing < 2 ? 'degraded' : 'down',
      checks,
      details: healthDetails,
    };
  }

  async check(): Promise<HealthStatus> {
    const checks = await this.runAllChecks();
    const healthDetails = await this.runTerminusHealthChecks();
    const failing = Object.values(checks).filter(v => !v).length;
    return {
      status: failing === 0 ? 'ok' : failing < 2 ? 'degraded' : 'down',
      checks,
      details: healthDetails,
      uptime: Date.now() - this.startTime,
    };
  }

  private async runAllChecks(): Promise<Record<string, boolean>> {
    const [stellar, database, redis, memory, eventIngestion, stellarProtocol] = await Promise.all([
      this.checkStellar(),
      this.checkDatabase(),
      this.checkRedis(),
      this.checkMemory(),
      this.checkEventIngestion(),
      this.checkProtocolCompatibility(),
    ]);

    return {
      api: true,
      stellar,
      database,
      redis,
      memory,
      eventIngestion,
      stellarProtocol,
    };
  }

  private checkMemory(): Promise<boolean> {
    return Promise.resolve(process.memoryUsage().heapUsed < 500 * 1024 * 1024);
  }

  /**
   * Redis is required infrastructure for rate limiting, idempotency keys, and
   * the outbox — closes #219. An unconfigured REDIS_URL still reports healthy
   * (this environment doesn't require Redis), but once configured a failed
   * ping counts against overall health instead of being silently invisible.
   * 
   * #1045: Performs a SET/GET canary check instead of just PING to verify Redis
   * is fully operational post-failover. A bare PING can return before replication
   * catch-up or value loading is complete, but SET/GET will fail if Redis is
   * still loading or inconsistent.
   */
  private async checkRedis(): Promise<boolean> {
    if (!this.redis) return true;
    try {
      // Use SET/GET round-trip instead of just PING to verify Redis is fully operational
      const canaryKey = '__redis_readiness_check__';
      const canaryValue = 'ok';

      // Try to set the canary key
      await this.redis.set(canaryKey, canaryValue, 'EX', 10);

      // Try to get it back
      const value = await this.redis.get(canaryKey);

      // Clean up
      await this.redis.del(canaryKey);

      return value === canaryValue;
    } catch {
      return false;
    }
  }

  /**
   * PostgreSQL is currently optional infrastructure — not yet a hard dependency of any
   * service — so an unconfigured pool reports healthy (true) rather than degraded. Once
   * configured, a failed ping does count against overall health.
   */
  private async checkDatabase(): Promise<boolean> {
    if (!this.database || !this.database.isConfigured) return true;
    return this.database.ping();
  }

  private async checkStellar(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        config.STELLAR_HEALTH_CHECK_TIMEOUT_MS,
      );
      const url = config.STELLAR_HORIZON_URL;
      const r = await fetch(`${url}/`, { signal: controller.signal });
      clearTimeout(timeoutId);
      return r.ok;
    } catch {
      return false;
    }
  }

  /**
   * Whether event ingestion has polled the chain recently, not just that its loop is
   * running — a poller stuck in a tight error-retry loop (e.g. bad RPC credentials) keeps
   * its process alive while never making progress (#987).
   */
  private checkEventIngestion(): Promise<boolean> {
    return Promise.resolve(this.ingestionHealth?.isHealthy() ?? true);
  }

  /**
   * Whether the Soroban RPC node's protocol version (read once at startup) falls inside the
   * range this backend was tested against. Unconfigured/unreachable reports healthy — that
   * failure mode already shows up in `stellar` (#980).
   */
  private checkProtocolCompatibility(): Promise<boolean> {
    return Promise.resolve(this.protocolCompatibility?.getStatus().compatible ?? true);
  }

  /**
   * Run Terminus-based structured health checks for detailed dependency breakdown.
   * Provides rich JSON health information for DevOps monitoring and Kubernetes probes.
   */
  private async runTerminusHealthChecks(): Promise<HealthCheckResult | undefined> {
    if (!this.health) return undefined;

    try {
      return await this.health.check([
        async (): Promise<HealthIndicatorResult> => this.checkPostgresIndicator(),
        async (): Promise<HealthIndicatorResult> => this.checkRedisIndicator(),
        async (): Promise<HealthIndicatorResult> => this.checkSorobanRpcIndicator(),
        async (): Promise<HealthIndicatorResult> => this.checkEventIngestionIndicator(),
        (): HealthIndicatorResult => this.checkProtocolCompatibilityIndicator(),
      ]);
    } catch (error) {
      // Terminus throws on failure — return the error result
      return error as HealthCheckResult;
    }
  }

  /** Postgres health indicator for Terminus */
  private async checkPostgresIndicator(): Promise<HealthIndicatorResult> {
    const isHealthy = await this.checkDatabase();
    return {
      postgres: {
        status: isHealthy ? 'up' : 'down',
        configured: this.database?.isConfigured ?? false,
      },
    };
  }

  /** Redis health indicator for Terminus */
  private async checkRedisIndicator(): Promise<HealthIndicatorResult> {
    const isHealthy = await this.checkRedis();
    return {
      redis: {
        status: isHealthy ? 'up' : 'down',
        configured: !!this.redis,
      },
    };
  }

  /** Soroban RPC node health indicator for Terminus */
  private async checkSorobanRpcIndicator(): Promise<HealthIndicatorResult> {
    const isHealthy = await this.checkStellar();
    return {
      soroban_rpc: {
        status: isHealthy ? 'up' : 'down',
        url: config.STELLAR_HORIZON_URL,
      },
    };
  }

  /** Event ingestion health indicator for Terminus, surfacing the last successful poll (#987) */
  private async checkEventIngestionIndicator(): Promise<HealthIndicatorResult> {
    const isHealthy = await this.checkEventIngestion();
    return {
      event_ingestion: {
        status: isHealthy ? 'up' : 'down',
        lastSuccessfulPollAt:
          this.ingestionHealth?.getLastSuccessfulPollAt()?.toISOString() ?? null,
      },
    };
  }

  /** Soroban RPC protocol-version compatibility indicator for Terminus (#980) */
  private checkProtocolCompatibilityIndicator(): HealthIndicatorResult {
    const status = this.protocolCompatibility?.getStatus();
    return {
      stellar_protocol: {
        status: (status?.compatible ?? true) ? 'up' : 'down',
        checked: status?.checked ?? false,
        protocolVersion: status?.protocolVersion ?? null,
        supportedRange: [
          status?.minSupported ?? config.SOROBAN_PROTOCOL_MIN_VERSION,
          status?.maxSupported ?? config.SOROBAN_PROTOCOL_MAX_VERSION,
        ],
      },
    };
  }
}
