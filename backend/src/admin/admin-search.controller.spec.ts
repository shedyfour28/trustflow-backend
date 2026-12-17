import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AdminSearchController } from './admin-search.controller';
import { AdminService } from './admin.service';
import { validateEnv } from '../config/env.config';

// AdminSearchController is guarded by AdminGuard, which reads config.ADMIN_ADDRESSES in its
// constructor — Nest instantiates guards during compile(), so validateEnv() must have already
// run, normally done once in main.ts.
validateEnv();

describe('AdminSearchController', () => {
  let controller: AdminSearchController;

  const mockService = { searchWallets: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminSearchController],
      providers: [{ provide: AdminService, useValue: mockService }],
    }).compile();

    controller = module.get<AdminSearchController>(AdminSearchController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates a valid query to the service with default pagination', async () => {
    mockService.searchWallets.mockResolvedValue({ data: [], total: 0 });

    await controller.search('blockchain dev');

    expect(mockService.searchWallets).toHaveBeenCalledWith('blockchain dev', {
      offset: 0,
      limit: 20,
    });
  });

  it('clamps offset and limit into their valid ranges', async () => {
    mockService.searchWallets.mockResolvedValue({ data: [], total: 0 });

    await controller.search('blockchain', -5, 1000);

    expect(mockService.searchWallets).toHaveBeenCalledWith('blockchain', {
      offset: 0,
      limit: 100,
    });
  });

  it('rejects a missing query', async () => {
    await expect(controller.search(undefined)).rejects.toThrow(BadRequestException);
    expect(mockService.searchWallets).not.toHaveBeenCalled();
  });

  it('rejects a query shorter than 2 characters', async () => {
    await expect(controller.search('a')).rejects.toThrow(BadRequestException);
    expect(mockService.searchWallets).not.toHaveBeenCalled();
  });

  it('rejects a query longer than 100 characters', async () => {
    await expect(controller.search('a'.repeat(101))).rejects.toThrow(BadRequestException);
    expect(mockService.searchWallets).not.toHaveBeenCalled();
  });

  it('passes a query with search-engine-reserved syntax straight through as plain text (#1033)', async () => {
    mockService.searchWallets.mockResolvedValue({ data: [], total: 0 });
    const crafted = '"unbalanced OR (nested';

    await controller.search(crafted);

    expect(mockService.searchWallets).toHaveBeenCalledWith(crafted, { offset: 0, limit: 20 });
  });
});
