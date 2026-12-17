import { Injectable } from '@nestjs/common';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { Horizon } from '@stellar/stellar-sdk';
import { getStellarConfig } from './stellar.config';
import { config } from '../config/env.config';

interface EndpointStatus {
  url: string;
  healthy: boolean;
  lastChecked: Date;
  failureCount: number;
  lastError?: string;
}

@Injectable()
export class RpcFailoverService {
  private readonly logger = new SanitizedLogger(RpcFailoverService.name);
  private horizonEndpoints: EndpointStatus[] = [];
  private sorobanEndpoints: EndpointStatus[] = [];
  private currentHorizonEndpoint!: string;
  private currentSorobanEndpoint!: string;
  private healthCheckInterval!: NodeJS.Timeout;
  private readonly HEALTH_CHECK_INTERVAL_MS = 30000; // 30 seconds
  private readonly MAX_FAILURES_BEFORE_UNHEALTHY = 3;

  constructor() {
    this.initializeEndpoints();
    this.startHealthChecks();
  }

  private initializeEndpoints() {
    const horizonUrls = (config.STELLAR_HORIZON_ENDPOINTS || getStellarConfig().horizonUrl)
      .split(',')
      .map(url => url.trim());
    const sorobanUrls = (config.SOROBAN_RPC_ENDPOINTS || getStellarConfig().sorobanRpcUrl)
      .split(',')
      .map(url => url.trim());

    // Initialize Horizon endpoints
    this.horizonEndpoints = horizonUrls.map(url => ({
      url,
      healthy: true,
      lastChecked: new Date(),
      failureCount: 0,
    }));

    // Initialize Soroban endpoints
    this.sorobanEndpoints = sorobanUrls.map(url => ({
      url,
      healthy: true,
      lastChecked: new Date(),
      failureCount: 0,
    }));

    // Set current endpoints to first in list (primary)
    this.currentHorizonEndpoint = this.horizonEndpoints[0]?.url || getStellarConfig().horizonUrl;
    this.currentSorobanEndpoint = this.sorobanEndpoints[0]?.url || getStellarConfig().sorobanRpcUrl;

    this.logger.log(`Initialized ${this.horizonEndpoints.length} Horizon endpoints`);
    this.logger.log(`Initialized ${this.sorobanEndpoints.length} Soroban RPC endpoints`);
  }

  private startHealthChecks() {
    this.healthCheckInterval = setInterval(
      () => this.performHealthChecks(),
      this.HEALTH_CHECK_INTERVAL_MS,
    );
    this.logger.log(`Started health checks every ${this.HEALTH_CHECK_INTERVAL_MS}ms`);
  }

  private async performHealthChecks() {
    await Promise.all([
      ...this.horizonEndpoints.map(endpoint => this.checkHorizonEndpoint(endpoint)),
      ...this.sorobanEndpoints.map(endpoint => this.checkSorobanEndpoint(endpoint)),
    ]);
  }

  private async checkHorizonEndpoint(endpoint: EndpointStatus): Promise<void> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        config.STELLAR_HEALTH_CHECK_TIMEOUT_MS,
      );

      const response = await fetch(`${endpoint.url}/ledgers?order=desc&limit=1`, {
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        endpoint.healthy = true;
        endpoint.failureCount = 0;
        endpoint.lastError = undefined;
      } else {
        endpoint.healthy = false;
        endpoint.failureCount++;
        endpoint.lastError = `HTTP ${response.status}`;

        // A node that's up but returning 5xx (e.g. its own maintenance/overload) must trigger
        // failover the same way a connection-level failure does (#899) — otherwise traffic
        // keeps hitting the degraded node until it happens to recover on its own.
        this.maybeSwitchHorizonEndpoint(endpoint);
      }
    } catch (error) {
      endpoint.healthy = false;
      endpoint.failureCount++;
      endpoint.lastError = error instanceof Error ? error.message : 'Unknown error';

      this.maybeSwitchHorizonEndpoint(endpoint);
    } finally {
      endpoint.lastChecked = new Date();
    }
  }

  private async checkSorobanEndpoint(endpoint: EndpointStatus): Promise<void> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        config.STELLAR_HEALTH_CHECK_TIMEOUT_MS,
      );

      const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getHealth',
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = (await response.json()) as any;
        if (data?.result?.status === 'healthy') {
          endpoint.healthy = true;
          endpoint.failureCount = 0;
          endpoint.lastError = undefined;
        } else {
          endpoint.healthy = false;
          endpoint.failureCount++;
          endpoint.lastError = `Unhealthy status: ${JSON.stringify(data)}`;
          this.maybeSwitchSorobanEndpoint(endpoint);
        }
      } else {
        endpoint.healthy = false;
        endpoint.failureCount++;
        endpoint.lastError = `HTTP ${response.status}`;

        // A node that's up but returning 5xx (e.g. its own maintenance/overload) must trigger
        // failover the same way a connection-level failure does (#899) — otherwise traffic
        // keeps hitting the degraded node until it happens to recover on its own.
        this.maybeSwitchSorobanEndpoint(endpoint);
      }
    } catch (error) {
      endpoint.healthy = false;
      endpoint.failureCount++;
      endpoint.lastError = error instanceof Error ? error.message : 'Unknown error';

      this.maybeSwitchSorobanEndpoint(endpoint);
    } finally {
      endpoint.lastChecked = new Date();
    }
  }

  /** Trigger failover once a Horizon endpoint's failure count crosses the threshold (#899). */
  private maybeSwitchHorizonEndpoint(endpoint: EndpointStatus): void {
    if (
      endpoint.url === this.currentHorizonEndpoint &&
      endpoint.failureCount >= this.MAX_FAILURES_BEFORE_UNHEALTHY
    ) {
      this.switchToHealthyHorizonEndpoint();
    }
  }

  /** Trigger failover once a Soroban RPC endpoint's failure count crosses the threshold (#899). */
  private maybeSwitchSorobanEndpoint(endpoint: EndpointStatus): void {
    if (
      endpoint.url === this.currentSorobanEndpoint &&
      endpoint.failureCount >= this.MAX_FAILURES_BEFORE_UNHEALTHY
    ) {
      this.switchToHealthySorobanEndpoint();
    }
  }

  private switchToHealthyHorizonEndpoint() {
    const healthyEndpoint = this.horizonEndpoints.find(ep => ep.healthy);
    if (healthyEndpoint && healthyEndpoint.url !== this.currentHorizonEndpoint) {
      this.logger.warn(
        `Switching Horizon endpoint from ${this.currentHorizonEndpoint} to ${healthyEndpoint.url}`,
      );
      this.currentHorizonEndpoint = healthyEndpoint.url;
    } else if (!healthyEndpoint) {
      this.logger.error('No healthy Horizon endpoints available');
    }
  }

  private switchToHealthySorobanEndpoint() {
    const healthyEndpoint = this.sorobanEndpoints.find(ep => ep.healthy);
    if (healthyEndpoint && healthyEndpoint.url !== this.currentSorobanEndpoint) {
      this.logger.warn(
        `Switching Soroban RPC endpoint from ${this.currentSorobanEndpoint} to ${healthyEndpoint.url}`,
      );
      this.currentSorobanEndpoint = healthyEndpoint.url;
    } else if (!healthyEndpoint) {
      this.logger.error('No healthy Soroban RPC endpoints available');
    }
  }

  getCurrentHorizonEndpoint(): string {
    return this.currentHorizonEndpoint;
  }

  getCurrentSorobanEndpoint(): string {
    return this.currentSorobanEndpoint;
  }

  getAllHorizonEndpoints(): EndpointStatus[] {
    return [...this.horizonEndpoints];
  }

  getAllSorobanEndpoints(): EndpointStatus[] {
    return [...this.sorobanEndpoints];
  }

  async getHorizonServer(): Promise<Horizon.Server> {
    // Try current endpoint first
    try {
      return new Horizon.Server(this.currentHorizonEndpoint);
    } catch (error) {
      this.logger.warn(
        `Failed to create Horizon server for ${this.currentHorizonEndpoint}: ${error}`,
      );
      // Fall back to primary endpoint from config
      return new Horizon.Server(getStellarConfig().horizonUrl);
    }
  }

  onModuleDestroy() {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }
  }
}
