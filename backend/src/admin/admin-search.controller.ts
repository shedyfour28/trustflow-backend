import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ZodError } from 'zod';
import { JwtAuthGuard } from '../auth/auth.guard';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';
import { SearchQuerySchema } from '../user-profile/user-profile.dto';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/**
 * Admin wallet search (#1033). Deliberately built on parameterized, structured lookups —
 * an exact wallet-address match or `UserProfileService`'s existing substring scan — rather
 * than any raw query-string interpolation, so there is no query syntax for a crafted `q` to
 * escape into.
 */
@ApiTags('Admin')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin')
export class AdminSearchController {
  constructor(private readonly adminService: AdminService) {}

  @Get('search')
  @ApiOperation({
    summary: 'Search wallets/profiles for admin use',
    description:
      'Exact-matches `q` against a wallet address when it looks like one, otherwise runs the ' +
      'same name/bio/skills substring search as the public profile search. Includes each ' +
      "result's email address, unlike the public endpoint.",
  })
  @ApiQuery({
    name: 'q',
    required: true,
    type: String,
    description: 'Search query (2-100 characters)',
  })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated wallet/profile search results' })
  @ApiResponse({ status: 400, description: 'q is missing, blank, or out of range' })
  @ApiResponse({ status: 401, description: 'Missing or invalid JWT' })
  @ApiResponse({ status: 403, description: 'Caller is authenticated but not an admin address' })
  async search(
    @Query('q') q: string | undefined,
    @Query('offset') offset?: number,
    @Query('limit') limit?: number,
  ) {
    let validated: { q: string };
    try {
      validated = SearchQuerySchema.parse({ q });
    } catch (err) {
      if (err instanceof ZodError) {
        throw new BadRequestException(err.errors[0]?.message ?? 'Invalid search query');
      }
      throw err;
    }

    const safeOffset = Math.max(0, Number(offset) || 0);
    const safeLimit = Math.min(Math.max(1, Number(limit) || DEFAULT_LIMIT), MAX_LIMIT);
    return this.adminService.searchWallets(validated.q, { offset: safeOffset, limit: safeLimit });
  }
}
