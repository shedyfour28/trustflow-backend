import { Test, TestingModule } from '@nestjs/testing';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { DiscordService } from '../webhook/discord.service';
import { validateEnv } from '../config/env.config';

// AdminController is guarded by AdminGuard, which reads config.ADMIN_ADDRESSES in its
// constructor — Nest instantiates guards during compile(), so validateEnv() must have
// already run — normally done once in main.ts.
validateEnv();

describe('AdminController', () => {
  let controller: AdminController;

  const mockService = {
    getOverview: jest.fn(),
    getEscrowAnalytics: jest.fn(),
    getGigAnalytics: jest.fn(),
    getDisputeAnalytics: jest.fn(),
  };

  const mockDiscordService = {
    getFailedNotifications: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        { provide: AdminService, useValue: mockService },
        { provide: DiscordService, useValue: mockDiscordService },
      ],
    }).compile();

    controller = module.get<AdminController>(AdminController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getOverview delegates to the service', async () => {
    mockService.getOverview.mockResolvedValue({ generatedAt: '2026-01-01T00:00:00.000Z' });
    expect(await controller.getOverview()).toEqual({ generatedAt: '2026-01-01T00:00:00.000Z' });
    expect(mockService.getOverview).toHaveBeenCalled();
  });

  // #903: GET /admin/analytics/overview must stay read-only — a query param like
  // `recalculate=true` must never trigger a side-effecting recalculation. The handler takes
  // no parameters at all, so there is nothing Express/Nest could route a query string into;
  // this test pins that down so a future edit can't reintroduce a mutate-capable param here.
  it('getOverview takes no parameters, so no query string can influence its behavior (#903)', () => {
    expect(controller.getOverview.length).toBe(0);
  });

  it('getOverview calls the service with no arguments regardless of how many times it runs (#903)', async () => {
    mockService.getOverview.mockResolvedValue({ generatedAt: '2026-01-01T00:00:00.000Z' });

    await controller.getOverview();
    await controller.getOverview();

    expect(mockService.getOverview).toHaveBeenCalledTimes(2);
    expect(mockService.getOverview).toHaveBeenNthCalledWith(1);
    expect(mockService.getOverview).toHaveBeenNthCalledWith(2);
  });

  it('getEscrowAnalytics delegates to the service', async () => {
    mockService.getEscrowAnalytics.mockResolvedValue({ total: 1 });
    expect(await controller.getEscrowAnalytics()).toEqual({ total: 1 });
  });

  it('getGigAnalytics delegates to the service', async () => {
    mockService.getGigAnalytics.mockResolvedValue({ total: 2 });
    expect(await controller.getGigAnalytics()).toEqual({ total: 2 });
  });

  it('getDisputeAnalytics delegates to the service', async () => {
    mockService.getDisputeAnalytics.mockReturnValue({ total: 3 });
    expect(await controller.getDisputeAnalytics()).toEqual({ total: 3 });
  });
});
