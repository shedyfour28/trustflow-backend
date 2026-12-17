import { Test, TestingModule } from '@nestjs/testing';
import { AdminService } from './admin.service';
import { EscrowService } from '../escrow/escrow.service';
import { GigService } from '../gig/gig.service';
import { DisputeSagaService } from '../dispute/dispute-saga.service';
import { DisputeStep, DisputeVerdict } from '../dispute/dispute.types';
import { ReputationService } from '../reputation/reputation.service';
import { MigrationRunnerService } from '../migration/migration-runner.service';
import { MigrationStatus } from '../migration/migration.types';
import { EscrowReconciliationService } from '../escrow-reconciliation/escrow-reconciliation.service';
import { GigStatus } from '../gig/gig.entity';
import { EscrowAnalyticsService } from './escrow-analytics.service';
import { UserProfileService } from '../user-profile/user-profile.service';

describe('AdminService', () => {
  let service: AdminService;

  const mockEscrowService = { findAll: jest.fn() };
  const mockGigService = { findAll: jest.fn() };
  const mockDisputeSagaService = { findAll: jest.fn() };
  const mockReputationService = { getTrackedAddressCount: jest.fn(), getLeaderboard: jest.fn() };
  const mockMigrationRunnerService = { findAll: jest.fn() };
  const mockReconciliationService = { findAll: jest.fn() };
  const mockEscrowAnalyticsService = { getPaginatedEscrowAnalytics: jest.fn() };
  const mockUserProfileService = { findByWalletAddress: jest.fn(), search: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: EscrowService, useValue: mockEscrowService },
        { provide: GigService, useValue: mockGigService },
        { provide: DisputeSagaService, useValue: mockDisputeSagaService },
        { provide: ReputationService, useValue: mockReputationService },
        { provide: MigrationRunnerService, useValue: mockMigrationRunnerService },
        { provide: EscrowReconciliationService, useValue: mockReconciliationService },
        { provide: EscrowAnalyticsService, useValue: mockEscrowAnalyticsService },
        { provide: UserProfileService, useValue: mockUserProfileService },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getEscrowAnalytics', () => {
    it('passes through the totals computed by EscrowAnalyticsService', async () => {
      mockEscrowAnalyticsService.getPaginatedEscrowAnalytics.mockResolvedValue({
        data: {
          total: 4,
          byStatus: { active: 2, released: 1, disputed: 1 },
          totalValueXLM: '175',
        },
        pagination: { total: 4, limit: 50, cursor: null, hasMore: false },
      });

      const result = await service.getEscrowAnalytics();

      expect(result).toEqual({
        total: 4,
        byStatus: { active: 2, released: 1, disputed: 1 },
        totalValueXLM: '175',
      });
      expect(mockEscrowAnalyticsService.getPaginatedEscrowAnalytics).toHaveBeenCalledWith(
        50,
        undefined,
      );
    });

    it('handles no escrows', async () => {
      mockEscrowAnalyticsService.getPaginatedEscrowAnalytics.mockResolvedValue({
        data: { total: 0, byStatus: {}, totalValueXLM: '0' },
        pagination: { total: 0, limit: 50, cursor: null, hasMore: false },
      });

      expect(await service.getEscrowAnalytics()).toEqual({
        total: 0,
        byStatus: {},
        totalValueXLM: '0',
      });
    });
  });

  describe('getGigAnalytics', () => {
    it('tallies gigs by status', async () => {
      mockGigService.findAll.mockResolvedValue([
        { status: GigStatus.OPEN },
        { status: GigStatus.OPEN },
        { status: GigStatus.EXPIRED },
      ]);

      expect(await service.getGigAnalytics()).toEqual({
        total: 3,
        byStatus: { [GigStatus.OPEN]: 2, [GigStatus.EXPIRED]: 1 },
      });
    });
  });

  describe('getDisputeAnalytics', () => {
    it('tallies by step and only counts a verdict once one is reached', async () => {
      mockDisputeSagaService.findAll.mockResolvedValue([
        { currentStep: DisputeStep.VOTING, verdict: undefined },
        { currentStep: DisputeStep.COMPLETED, verdict: DisputeVerdict.BENEFICIARY_WINS },
        { currentStep: DisputeStep.COMPLETED, verdict: DisputeVerdict.BENEFICIARY_WINS },
      ]);

      expect(await service.getDisputeAnalytics()).toEqual({
        total: 3,
        byStep: { [DisputeStep.VOTING]: 1, [DisputeStep.COMPLETED]: 2 },
        byVerdict: { [DisputeVerdict.BENEFICIARY_WINS]: 2 },
      });
    });
  });

  describe('getReputationAnalytics', () => {
    it('delegates to the reputation service with the overview top-N limit', async () => {
      mockReputationService.getTrackedAddressCount.mockResolvedValue(42);
      mockReputationService.getLeaderboard.mockResolvedValue([{ address: 'GABC', score: 10 }]);

      const result = await service.getReputationAnalytics();

      expect(mockReputationService.getLeaderboard).toHaveBeenCalledWith(5);
      expect(result).toEqual({
        trackedAddresses: 42,
        topAddresses: [{ address: 'GABC', score: 10 }],
      });
    });
  });

  describe('getMigrationAnalytics', () => {
    it('tallies runs by status', async () => {
      mockMigrationRunnerService.findAll.mockResolvedValue([
        { status: MigrationStatus.COMPLETED },
        { status: MigrationStatus.FAILED },
      ]);

      expect(await service.getMigrationAnalytics()).toEqual({
        total: 2,
        byStatus: { [MigrationStatus.COMPLETED]: 1, [MigrationStatus.FAILED]: 1 },
      });
    });
  });

  describe('getReconciliationAnalytics', () => {
    it('sums drift counts and reports the most recent completion time', async () => {
      mockReconciliationService.findAll.mockResolvedValue([
        { completedAt: '2026-01-01T00:00:00.000Z', driftCount: 2, repairedCount: 2 },
        { completedAt: '2026-02-01T00:00:00.000Z', driftCount: 1, repairedCount: 0 },
      ]);

      expect(await service.getReconciliationAnalytics()).toEqual({
        totalRuns: 2,
        totalDriftsDetected: 3,
        totalDriftsRepaired: 2,
        lastRunAt: '2026-02-01T00:00:00.000Z',
      });
    });

    it('reports undefined lastRunAt when no runs exist', async () => {
      mockReconciliationService.findAll.mockResolvedValue([]);
      expect((await service.getReconciliationAnalytics()).lastRunAt).toBeUndefined();
    });
  });

  describe('getOverview', () => {
    it('assembles every section plus a generatedAt timestamp', async () => {
      mockEscrowAnalyticsService.getPaginatedEscrowAnalytics.mockResolvedValue({
        data: { total: 0, byStatus: {}, totalValueXLM: '0' },
        pagination: { total: 0, limit: 50, cursor: null, hasMore: false },
      });
      mockGigService.findAll.mockResolvedValue([]);
      mockDisputeSagaService.findAll.mockReturnValue([]);
      mockReputationService.getTrackedAddressCount.mockReturnValue(0);
      mockReputationService.getLeaderboard.mockReturnValue([]);
      mockMigrationRunnerService.findAll.mockReturnValue([]);
      mockReconciliationService.findAll.mockReturnValue([]);

      const result = await service.getOverview();

      expect(result.generatedAt).toEqual(expect.any(String));
      expect(new Date(result.generatedAt).toString()).not.toEqual('Invalid Date');
      expect(result).toEqual(
        expect.objectContaining({
          escrows: { total: 0, byStatus: {}, totalValueXLM: '0' },
          gigs: { total: 0, byStatus: {} },
          disputes: { total: 0, byStep: {}, byVerdict: {} },
          reputation: { trackedAddresses: 0, topAddresses: [] },
          migrations: { total: 0, byStatus: {} },
          reconciliation: {
            totalRuns: 0,
            totalDriftsDetected: 0,
            totalDriftsRepaired: 0,
            lastRunAt: undefined,
          },
        }),
      );
    });

    it('serves repeat calls from a short-lived cache instead of re-running the aggregates (#945)', async () => {
      mockEscrowAnalyticsService.getPaginatedEscrowAnalytics.mockResolvedValue({
        data: { total: 0, byStatus: {}, totalValueXLM: '0' },
        pagination: { total: 0, limit: 50, cursor: null, hasMore: false },
      });
      mockGigService.findAll.mockResolvedValue([]);
      mockDisputeSagaService.findAll.mockReturnValue([]);
      mockReputationService.getTrackedAddressCount.mockReturnValue(0);
      mockReputationService.getLeaderboard.mockReturnValue([]);
      mockMigrationRunnerService.findAll.mockReturnValue([]);
      mockReconciliationService.findAll.mockReturnValue([]);
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

      const first = await service.getOverview();
      const second = await service.getOverview();
      expect(second).toBe(first);
      expect(mockGigService.findAll).toHaveBeenCalledTimes(1);

      nowSpy.mockReturnValue(1_000_000 + AdminService.OVERVIEW_CACHE_TTL_MS + 1);
      await service.getOverview();
      expect(mockGigService.findAll).toHaveBeenCalledTimes(2);
      nowSpy.mockRestore();
    });
  });

  // ─── searchWallets() (#1033) ────────────────────────────────────────────────

  describe('searchWallets', () => {
    const VALID_ADDRESS = `G${'A'.repeat(55)}`;

    it('routes a StrKey-shaped query to an exact wallet lookup', async () => {
      mockUserProfileService.findByWalletAddress.mockResolvedValue({
        id: 'u1',
        walletAddress: VALID_ADDRESS,
        name: 'Alice',
        email: 'alice@example.com',
        rating: 0,
        ratingCount: 0,
        completedJobs: 0,
        status: 'active',
        userType: 'freelancer',
        isVerified: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });

      const result = await service.searchWallets(VALID_ADDRESS);

      expect(mockUserProfileService.findByWalletAddress).toHaveBeenCalledWith(VALID_ADDRESS);
      expect(mockUserProfileService.search).not.toHaveBeenCalled();
      expect(result.total).toBe(1);
      expect(result.data[0]).toEqual(expect.objectContaining({ walletAddress: VALID_ADDRESS }));
    });

    it('returns an empty page when the exact wallet address is not found', async () => {
      mockUserProfileService.findByWalletAddress.mockRejectedValue(new Error('not found'));

      expect(await service.searchWallets(VALID_ADDRESS)).toEqual({ data: [], total: 0 });
    });

    it('falls back to the substring search for a non-address query, never interpolating it', async () => {
      mockUserProfileService.search.mockResolvedValue({ data: [], total: 0 });

      await service.searchWallets("blockchain'; DROP TABLE profiles; --");

      expect(mockUserProfileService.findByWalletAddress).not.toHaveBeenCalled();
      expect(mockUserProfileService.search).toHaveBeenCalledWith(
        "blockchain'; DROP TABLE profiles; --",
        undefined,
      );
    });

    it('trims the query before deciding which path to take', async () => {
      mockUserProfileService.search.mockResolvedValue({ data: [], total: 0 });

      await service.searchWallets('  blockchain  ');

      expect(mockUserProfileService.search).toHaveBeenCalledWith('blockchain', undefined);
    });
  });
});
