import { Global, Module } from '@nestjs/common';
import { EscrowModule } from '../escrow/escrow.module';
import { GigModule } from '../gig/gig.module';
import { DisputeModule } from '../dispute/dispute.module';
import { ReputationModule } from '../reputation/reputation.module';
import { MigrationModule } from '../migration/migration.module';
import { EscrowReconciliationModule } from '../escrow-reconciliation/escrow-reconciliation.module';
import { UserProfileModule } from '../user-profile/user-profile.module';
import { AdminController } from './admin.controller';
import { AdminAddressesController } from './admin-addresses.controller';
import { AdminSearchController } from './admin-search.controller';
import { AdminService } from './admin.service';
import { AdminGuard } from './admin.guard';
import { AdminAddressRegistryService } from './admin-address-registry.service';
import { NotificationService } from '../notification/notification.service';

/**
 * `@Global()` so `AdminAddressRegistryService` (and `AdminGuard`, which depends on it) are
 * reachable from every module that guards a route with `AdminGuard` — most of them don't
 * import `AdminModule` and instead rely on Nest implicitly providing the guard class where
 * it's referenced in `@UseGuards()` (#904).
 */
@Global()
@Module({
  imports: [
    EscrowModule,
    GigModule,
    DisputeModule,
    ReputationModule,
    MigrationModule,
    EscrowReconciliationModule,
    UserProfileModule,
  ],
  controllers: [AdminController, AdminAddressesController, AdminSearchController],
  // NotificationService (not NotificationModule — see auth.module.ts for why) is provided
  // directly so AdminAddressRegistryService can alert a wallet when it's granted admin
  // access (#1031).
  providers: [AdminService, AdminGuard, AdminAddressRegistryService, NotificationService],
  exports: [AdminAddressRegistryService],
})
export class AdminModule {}
