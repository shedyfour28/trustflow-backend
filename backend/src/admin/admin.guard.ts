import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { config, JWT_AUDIENCE } from '../config/env.config';
import { normalizeAdminAddress, parseAdminAddresses } from './admin-addresses.util';
import { AdminAddressRegistryService } from './admin-address-registry.service';

/**
 * Restricts access to addresses listed in `ADMIN_ADDRESSES` (comma-separated Stellar public
 * keys). Runs after `JwtAuthGuard`, which is what populates `request.user.address` — there is
 * no separate admin login flow, an admin authenticates with the same wallet-signature flow as
 * everyone else and is simply allow-listed by address.
 *
 * Deny-by-default: an unset or empty `ADMIN_ADDRESSES` locks every admin route out rather than
 * leaving them open, since there is no safe default allow-list for a protocol-admin surface.
 *
 * When `AdminAddressRegistryService` is reachable (it's exported globally by `AdminModule`),
 * membership is delegated to it so a runtime revoke/grant takes effect without restarting the
 * service (#904); otherwise this falls back to the static `ADMIN_ADDRESSES` snapshot taken at
 * construction, exactly as before — kept so a bare `new AdminGuard()` (used throughout this
 * file's own tests) still works with no DI container involved.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly logger = new SanitizedLogger(AdminGuard.name);
  private readonly adminAddresses: Set<string>;

  constructor(@Optional() private readonly registry?: AdminAddressRegistryService) {
    this.adminAddresses = parseAdminAddresses(config.ADMIN_ADDRESSES);

    const baselineSize = this.registry ? this.registry.envAddressCount : this.adminAddresses.size;
    if (baselineSize === 0) {
      this.logger.warn(
        'ADMIN_ADDRESSES is not configured — every admin route will return 403 until it is set',
      );
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user: { address?: string; aud?: string } | undefined = request.user;
    const address = user?.address;

    // Defense in depth (#1038): re-checked here, independently of JwtAuthGuard's own
    // audience verification, so this route's safety never rests solely on neither check
    // ever having a gap.
    if (user?.aud !== JWT_AUDIENCE) {
      this.logger.warn(`Admin access denied (audience mismatch) for ${address ?? 'unauthenticated caller'}`);
      throw new ForbiddenException('Admin access required');
    }

    const isAdmin = address
      ? this.registry
        ? this.registry.isAdmin(address)
        : this.adminAddresses.has(normalizeAdminAddress(address))
      : false;

    if (!isAdmin) {
      this.logger.warn(`Admin access denied for ${address ?? 'unauthenticated caller'}`);
      throw new ForbiddenException('Admin access required');
    }

    return true;
  }
}
