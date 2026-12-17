import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/auth.guard';
import { AdminGuard } from './admin.guard';
import { AdminAddressRegistryService } from './admin-address-registry.service';
import { AdminAddressActionDto } from './admin-addresses.dto';

/**
 * Runtime overlay on top of the `ADMIN_ADDRESSES` env var (#904): lets an existing admin
 * revoke or grant admin access immediately, without redeploying or restarting the service —
 * the whole point during an incident, where a compromised admin wallet needs to be locked out
 * right away rather than at the next deploy.
 */
@ApiTags('Admin')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin/addresses')
export class AdminAddressesController {
  constructor(private readonly registry: AdminAddressRegistryService) {}

  @Post('revoke')
  @ApiOperation({
    summary: 'Revoke admin access for an address immediately',
    description:
      'Takes effect on this instance right away and propagates to the rest of the fleet on ' +
      'their next refresh (a few seconds), without a restart. Works even on an address that ' +
      'is part of the bootstrap ADMIN_ADDRESSES list.',
  })
  @ApiResponse({ status: 201, description: 'Address revoked' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({ status: 403, description: 'Caller is authenticated but not an admin address' })
  async revoke(@Body() dto: AdminAddressActionDto) {
    await this.registry.revoke(dto.address);
    return { address: dto.address, status: 'revoked' };
  }

  @Post('restore')
  @ApiOperation({ summary: 'Clear a runtime revocation, restoring prior admin access' })
  @ApiResponse({ status: 201, description: 'Revocation cleared' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({ status: 403, description: 'Caller is authenticated but not an admin address' })
  async restore(@Body() dto: AdminAddressActionDto) {
    await this.registry.restore(dto.address);
    return { address: dto.address, status: 'restored' };
  }

  @Post('grant')
  @ApiOperation({
    summary: 'Grant admin access to an address at runtime',
    description:
      'Does not modify ADMIN_ADDRESSES — the grant is Redis-backed and lost if Redis state is cleared.',
  })
  @ApiResponse({ status: 201, description: 'Address granted admin access' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({ status: 403, description: 'Caller is authenticated but not an admin address' })
  async grant(@Body() dto: AdminAddressActionDto) {
    await this.registry.grant(dto.address);
    return { address: dto.address, status: 'granted' };
  }

  @Post('revoke-grant')
  @ApiOperation({
    summary: 'Remove a runtime grant',
    description:
      'No-op for an address that is admin via the bootstrap ADMIN_ADDRESSES list rather than a runtime grant.',
  })
  @ApiResponse({ status: 201, description: 'Runtime grant removed' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({ status: 403, description: 'Caller is authenticated but not an admin address' })
  async revokeGrant(@Body() dto: AdminAddressActionDto) {
    await this.registry.revokeGrant(dto.address);
    return { address: dto.address, status: 'grant-removed' };
  }
}
