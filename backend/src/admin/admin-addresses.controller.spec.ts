import { Test, TestingModule } from '@nestjs/testing';
import { AdminAddressesController } from './admin-addresses.controller';
import { AdminAddressRegistryService } from './admin-address-registry.service';
import { validateEnv } from '../config/env.config';

// AdminAddressesController is guarded by AdminGuard, which reads config.ADMIN_ADDRESSES in its
// constructor — Nest instantiates guards during compile(), so validateEnv() must have already
// run, normally done once in main.ts.
validateEnv();

describe('AdminAddressesController', () => {
  let controller: AdminAddressesController;

  const mockRegistry = {
    revoke: jest.fn(),
    restore: jest.fn(),
    grant: jest.fn(),
    revokeGrant: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminAddressesController],
      providers: [{ provide: AdminAddressRegistryService, useValue: mockRegistry }],
    }).compile();

    controller = module.get<AdminAddressesController>(AdminAddressesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('revoke delegates to the registry', async () => {
    expect(await controller.revoke({ address: 'GADMIN1' })).toEqual({
      address: 'GADMIN1',
      status: 'revoked',
    });
    expect(mockRegistry.revoke).toHaveBeenCalledWith('GADMIN1');
  });

  it('restore delegates to the registry', async () => {
    expect(await controller.restore({ address: 'GADMIN1' })).toEqual({
      address: 'GADMIN1',
      status: 'restored',
    });
    expect(mockRegistry.restore).toHaveBeenCalledWith('GADMIN1');
  });

  it('grant delegates to the registry', async () => {
    expect(await controller.grant({ address: 'GRUNTIME' })).toEqual({
      address: 'GRUNTIME',
      status: 'granted',
    });
    expect(mockRegistry.grant).toHaveBeenCalledWith('GRUNTIME');
  });

  it('revokeGrant delegates to the registry', async () => {
    expect(await controller.revokeGrant({ address: 'GRUNTIME' })).toEqual({
      address: 'GRUNTIME',
      status: 'grant-removed',
    });
    expect(mockRegistry.revokeGrant).toHaveBeenCalledWith('GRUNTIME');
  });
});
