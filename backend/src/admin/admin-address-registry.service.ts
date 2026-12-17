import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../common/redis/redis.module';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { config } from '../config/env.config';
import { normalizeAdminAddress, parseAdminAddresses } from './admin-addresses.util';
import { NotificationService } from '../notification/notification.service';

const REVOKED_KEY = 'admin:addresses:revoked';
const GRANTED_KEY = 'admin:addresses:granted';
const REFRESH_INTERVAL_MS = 5_000;

/**
 * Overlays a Redis-backed revoke/grant list on top of the static `ADMIN_ADDRESSES` env var, so
 * an admin can be revoked — or granted — at runtime without a full service restart (#904).
 * `ADMIN_ADDRESSES` remains the bootstrap list; Redis only ever adds a delta on top of it, so a
 * fresh deploy with no Redis state behaves exactly as it did before this overlay existed.
 *
 * `isAdmin()` is kept synchronous, reading an in-memory snapshot that a background timer
 * refreshes every `REFRESH_INTERVAL_MS`, so `AdminGuard.canActivate()` doesn't need to become
 * async (and every other instance in the fleet picks up a revocation within one refresh
 * interval). `revoke()`/`restore()`/`grant()`/`revokeGrant()` update that local snapshot
 * immediately in addition to writing through to Redis, so the instance that served the admin
 * action itself never waits out its own refresh timer.
 */
@Injectable()
export class AdminAddressRegistryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new SanitizedLogger(AdminAddressRegistryService.name);
  private readonly envAddresses: Set<string>;
  private revoked = new Set<string>();
  private granted = new Set<string>();
  private refreshTimer?: NodeJS.Timeout;

  constructor(
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null = null,
    @Optional() private readonly notificationService?: NotificationService,
  ) {
    this.envAddresses = parseAdminAddresses(config.ADMIN_ADDRESSES);
  }

  onModuleInit(): void {
    if (!this.redis) return;
    void this.refresh();
    this.refreshTimer = setInterval(() => void this.refresh(), REFRESH_INTERVAL_MS);
    this.refreshTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }

  /** Size of the bootstrap (env-var) admin list, for the guard's deny-by-default warning. */
  get envAddressCount(): number {
    return this.envAddresses.size;
  }

  /** Whether `address` currently has admin access, combining the env baseline with the Redis overlay. */
  isAdmin(address: string): boolean {
    const normalized = normalizeAdminAddress(address);
    if (this.revoked.has(normalized)) return false;
    return this.envAddresses.has(normalized) || this.granted.has(normalized);
  }

  /** Revokes `address` immediately, even if it's part of the bootstrap `ADMIN_ADDRESSES` list. */
  async revoke(address: string): Promise<void> {
    const normalized = normalizeAdminAddress(address);
    this.revoked.add(normalized);
    this.granted.delete(normalized);
    if (this.redis) {
      await this.redis.multi().sadd(REVOKED_KEY, normalized).srem(GRANTED_KEY, normalized).exec();
    }
  }

  /** Clears a runtime revocation, restoring whatever access `address` had before it was revoked. */
  async restore(address: string): Promise<void> {
    const normalized = normalizeAdminAddress(address);
    this.revoked.delete(normalized);
    if (this.redis) await this.redis.srem(REVOKED_KEY, normalized);
  }

  /**
   * Grants `address` admin access at runtime, without editing `ADMIN_ADDRESSES` or restarting.
   * Also alerts the wallet that it now has admin privileges (#1031) — best-effort, so a failed
   * notification never stops the grant itself from taking effect.
   */
  async grant(address: string): Promise<void> {
    const normalized = normalizeAdminAddress(address);
    this.granted.add(normalized);
    this.revoked.delete(normalized);
    if (this.redis) {
      await this.redis.multi().sadd(GRANTED_KEY, normalized).srem(REVOKED_KEY, normalized).exec();
    }
    await this.notifyGrant(normalized);
  }

  /** Removes a runtime grant; has no effect on `address` if it's admin via the env baseline. */
  async revokeGrant(address: string): Promise<void> {
    const normalized = normalizeAdminAddress(address);
    this.granted.delete(normalized);
    if (this.redis) await this.redis.srem(GRANTED_KEY, normalized);
  }

  private async notifyGrant(address: string): Promise<void> {
    if (!this.notificationService) return;
    try {
      await this.notificationService.notifyAdminRoleGranted(address);
    } catch (err) {
      this.logger.warn(
        `Failed to notify ${address} of its admin role grant: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async refresh(): Promise<void> {
    if (!this.redis) return;
    try {
      const [revokedList, grantedList] = await Promise.all([
        this.redis.smembers(REVOKED_KEY),
        this.redis.smembers(GRANTED_KEY),
      ]);
      this.revoked = new Set(revokedList);
      this.granted = new Set(grantedList);
    } catch (err) {
      this.logger.error(
        'Failed to refresh admin address overrides from Redis; keeping last known state',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }
}
