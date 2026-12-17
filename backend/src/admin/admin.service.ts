import { Injectable } from '@nestjs/common';
import { EscrowAnalyticsService } from './escrow-analytics.service';
import { EscrowService } from '../escrow/escrow.service';
import { GigService } from '../gig/gig.service';
import { DisputeSagaService } from '../dispute/dispute-saga.service';
import { DisputeVerdict } from '../dispute/dispute.types';
import { ReputationService } from '../reputation/reputation.service';
import { MigrationRunnerService } from '../migration/migration-runner.service';
import { EscrowReconciliationService } from '../escrow-reconciliation/escrow-reconciliation.service';
import { UserProfileService } from '../user-profile/user-profile.service';
import { toOwnerProfile } from '../user-profile/user-profile.mapper';
import { OwnerProfileResponseDto } from '../user-profile/user-profile.dto';
import { sumAmounts } from '../common/amount';
import {
  ADMIN_OVERVIEW_REPUTATION_TOP_N,
  AnalyticsOverview,
  DisputeAnalytics,
  EscrowAnalytics,
  GigAnalytics,
  MigrationAnalytics,
  ReconciliationAnalytics,
  ReputationAnalytics,
} from './admin.types';

/** Same pattern `user-profile.dto.ts` validates `walletAddress` against. */
const STELLAR_ADDRESS_REGEX = /^G[A-Z2-7]{55}$/;

/**
 * Read-only aggregation over the existing domain services — no new persistence of its own.
 * Every figure here is a derived view (counts, sums, groupings) of state each module already
 * owns and exposes, so there is nothing here that could drift from the source of truth.
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly escrowService: EscrowService,
    private readonly gigService: GigService,
    private readonly disputeSagaService: DisputeSagaService,
    private readonly reputationService: ReputationService,
    private readonly migrationRunnerService: MigrationRunnerService,
    private readonly reconciliationService: EscrowReconciliationService,
    private readonly escrowAnalyticsService: EscrowAnalyticsService,
    private readonly userProfileService: UserProfileService,
  ) {}

  /** Short-lived cache-aside for the dashboard overview, which runs full-table aggregates (#945). */
  static readonly OVERVIEW_CACHE_TTL_MS = 30_000;
  private overviewCache?: { expiresAt: number; value: Promise<AnalyticsOverview> };

  getOverview(): Promise<AnalyticsOverview> {
    const now = Date.now();
    if (this.overviewCache && this.overviewCache.expiresAt > now) {
      return this.overviewCache.value;
    }
    const value = this.computeOverview();
    this.overviewCache = { expiresAt: now + AdminService.OVERVIEW_CACHE_TTL_MS, value };
    // Don't keep a failed computation cached.
    value.catch(() => {
      if (this.overviewCache?.value === value) this.overviewCache = undefined;
    });
    return value;
  }

  private async computeOverview(): Promise<AnalyticsOverview> {
    const [escrows, gigs, disputes, reputation, migrations, reconciliation] = await Promise.all([
      this.getEscrowAnalytics(),
      this.getGigAnalytics(),
      this.getDisputeAnalytics(),
      this.getReputationAnalytics(),
      this.getMigrationAnalytics(),
      this.getReconciliationAnalytics(),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      escrows,
      gigs,
      disputes,
      reputation,
      migrations,
      reconciliation,
    };
  }

  async getEscrowAnalytics(
    limit = 50,
    cursor?: string,
  ): Promise<EscrowAnalytics> {
    const analytics = await this.escrowAnalyticsService.getPaginatedEscrowAnalytics(
      limit,
      cursor,
    );

    return {
      total: analytics.data.total,
      byStatus: analytics.data.byStatus,
      totalValueXLM: analytics.data.totalValueXLM,
    };
  }

  async getGigAnalytics(): Promise<GigAnalytics> {
    const gigs = await this.gigService.findAll();
    return { total: gigs.length, byStatus: this.tally(gigs.map(gig => gig.status)) };
  }

  async getDisputeAnalytics(): Promise<DisputeAnalytics> {
    const sagas = await this.disputeSagaService.findAll();
    return {
      total: sagas.length,
      byStep: this.tally(sagas.map(saga => saga.currentStep)),
      byVerdict: this.tally(
        sagas.map(saga => saga.verdict).filter((verdict): verdict is DisputeVerdict => !!verdict),
      ),
    };
  }

  async getReputationAnalytics(): Promise<ReputationAnalytics> {
    const [trackedAddresses, topAddresses] = await Promise.all([
      this.reputationService.getTrackedAddressCount(),
      this.reputationService.getLeaderboard(ADMIN_OVERVIEW_REPUTATION_TOP_N),
    ]);
    return { trackedAddresses, topAddresses };
  }

  async getMigrationAnalytics(): Promise<MigrationAnalytics> {
    const runs = await this.migrationRunnerService.findAll();
    return { total: runs.length, byStatus: this.tally(runs.map(run => run.status)) };
  }

  async getReconciliationAnalytics(): Promise<ReconciliationAnalytics> {
    const runs = await this.reconciliationService.findAll();
    const lastRunAt = runs.reduce<string | undefined>(
      (latest, run) => (!latest || run.completedAt > latest ? run.completedAt : latest),
      undefined,
    );

    return {
      totalRuns: runs.length,
      totalDriftsDetected: runs.reduce((sum, run) => sum + run.driftCount, 0),
      totalDriftsRepaired: runs.reduce((sum, run) => sum + run.repairedCount, 0),
      lastRunAt,
    };
  }

  /**
   * Admin-only wallet search (#1033). An exact, StrKey-shaped `query` is routed to a direct
   * wallet lookup; anything else goes through `UserProfileService.search()`'s existing
   * substring scan. Both paths are plain, parameterized method calls — `query` is never
   * concatenated or interpolated into a query string of any kind, so there's no query-syntax
   * for a crafted input to escape into.
   */
  async searchWallets(
    query: string,
    options?: { offset?: number; limit?: number },
  ): Promise<{ data: OwnerProfileResponseDto[]; total: number }> {
    const trimmed = query.trim();

    if (STELLAR_ADDRESS_REGEX.test(trimmed)) {
      try {
        const profile = await this.userProfileService.findByWalletAddress(trimmed);
        return { data: [toOwnerProfile(profile)], total: 1 };
      } catch {
        return { data: [], total: 0 };
      }
    }

    const page = await this.userProfileService.search(trimmed, options);
    return { data: page.data.map(toOwnerProfile), total: page.total };
  }

  private tally(values: string[]): Record<string, number> {
    return values.reduce<Record<string, number>>((acc, value) => {
      acc[value] = (acc[value] ?? 0) + 1;
      return acc;
    }, {});
  }
}
