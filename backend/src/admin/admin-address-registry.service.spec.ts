import { Test, TestingModule } from '@nestjs/testing';
import { AdminAddressRegistryService } from './admin-address-registry.service';
import { REDIS_CLIENT } from '../common/redis/redis.module';
import { makeFakeRedisClient, FakeRedisClient } from '../testing/fake-redis-client';
import { validateEnv, resetEnvConfig } from '../config/env.config';
import { NotificationService } from '../notification/notification.service';

function setAdminAddresses(value: string | undefined): void {
  if (value === undefined) delete process.env.ADMIN_ADDRESSES;
  else process.env.ADMIN_ADDRESSES = value;
  resetEnvConfig();
  validateEnv();
}

describe('AdminAddressRegistryService', () => {
  const ORIGINAL_ADMIN_ADDRESSES = process.env.ADMIN_ADDRESSES;
  let redis: FakeRedisClient;
  let service: AdminAddressRegistryService;

  async function build(): Promise<AdminAddressRegistryService> {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AdminAddressRegistryService, { provide: REDIS_CLIENT, useValue: redis }],
    }).compile();
    return module.get(AdminAddressRegistryService);
  }

  beforeEach(() => {
    redis = makeFakeRedisClient();
    setAdminAddresses('GADMIN1');
  });

  afterEach(() => {
    service.onModuleDestroy();
    setAdminAddresses(ORIGINAL_ADMIN_ADDRESSES);
  });

  it('treats the env baseline address as admin with no overrides', async () => {
    service = await build();
    expect(service.isAdmin('GADMIN1')).toBe(true);
    expect(service.isAdmin('GNOTADMIN')).toBe(false);
  });

  it('revoke() immediately locks out an env-baseline admin', async () => {
    service = await build();
    await service.revoke('GADMIN1');
    expect(service.isAdmin('GADMIN1')).toBe(false);
  });

  it('restore() undoes a revocation', async () => {
    service = await build();
    await service.revoke('GADMIN1');
    await service.restore('GADMIN1');
    expect(service.isAdmin('GADMIN1')).toBe(true);
  });

  it('grant() admits an address outside the env baseline', async () => {
    service = await build();
    expect(service.isAdmin('GRUNTIME')).toBe(false);
    await service.grant('GRUNTIME');
    expect(service.isAdmin('GRUNTIME')).toBe(true);
  });

  it('grant() notifies the wallet that it was granted admin access (#1031)', async () => {
    const notificationService = { notifyAdminRoleGranted: jest.fn().mockResolvedValue(true) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminAddressRegistryService,
        { provide: REDIS_CLIENT, useValue: redis },
        { provide: NotificationService, useValue: notificationService },
      ],
    }).compile();
    service = module.get(AdminAddressRegistryService);

    await service.grant('GRUNTIME');

    expect(notificationService.notifyAdminRoleGranted).toHaveBeenCalledWith('GRUNTIME');
  });

  it('grant() still grants access even if the notification fails (#1031)', async () => {
    const notificationService = {
      notifyAdminRoleGranted: jest.fn().mockRejectedValue(new Error('email provider down')),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminAddressRegistryService,
        { provide: REDIS_CLIENT, useValue: redis },
        { provide: NotificationService, useValue: notificationService },
      ],
    }).compile();
    service = module.get(AdminAddressRegistryService);

    await expect(service.grant('GRUNTIME')).resolves.toBeUndefined();
    expect(service.isAdmin('GRUNTIME')).toBe(true);
  });

  it('revokeGrant() removes a runtime grant without affecting the env baseline', async () => {
    service = await build();
    await service.grant('GRUNTIME');
    await service.revokeGrant('GRUNTIME');
    expect(service.isAdmin('GRUNTIME')).toBe(false);
    expect(service.isAdmin('GADMIN1')).toBe(true);
  });

  it('a revoke takes priority over a grant for the same address', async () => {
    service = await build();
    await service.grant('GRUNTIME');
    await service.revoke('GRUNTIME');
    expect(service.isAdmin('GRUNTIME')).toBe(false);
  });

  it('persists revoke/grant to Redis so another instance picks it up on refresh', async () => {
    service = await build();
    await service.revoke('GADMIN1');
    await service.grant('GRUNTIME');

    const other = await build();
    // Exercises the same refresh the background timer would run, without waiting for it.
    await (other as unknown as { refresh(): Promise<void> }).refresh();

    expect(other.isAdmin('GADMIN1')).toBe(false);
    expect(other.isAdmin('GRUNTIME')).toBe(true);
  });

  it('falls back to env-only behavior with no Redis client', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AdminAddressRegistryService, { provide: REDIS_CLIENT, useValue: null }],
    }).compile();
    service = module.get(AdminAddressRegistryService);

    expect(service.isAdmin('GADMIN1')).toBe(true);
    await service.revoke('GADMIN1'); // updates local state only; no Redis to write through to
    expect(service.isAdmin('GADMIN1')).toBe(false);
  });

  it('envAddressCount reflects the parsed ADMIN_ADDRESSES size', async () => {
    setAdminAddresses('GADMIN1,GADMIN2');
    service = await build();
    expect(service.envAddressCount).toBe(2);
  });
});
