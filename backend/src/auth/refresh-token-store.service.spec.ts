import type { Redis } from 'ioredis';
import { RefreshTokenStoreService } from './refresh-token-store.service';
import { NotificationService } from '../notification/notification.service';

function buildRedisMock() {
  const store = new Map<string, string>();
  const sets = new Map<string, Set<string>>();

  const redis = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    getdel: jest.fn((key: string) => {
      const value = store.get(key) ?? null;
      store.delete(key);
      return Promise.resolve(value);
    }),
    set: jest.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve('OK' as const);
    }),
    del: jest.fn((...keys: string[]) => {
      let count = 0;
      for (const key of keys) {
        if (store.delete(key)) count += 1;
        sets.delete(key);
      }
      return Promise.resolve(count);
    }),
    sadd: jest.fn((key: string, ...members: string[]) => {
      if (!sets.has(key)) sets.set(key, new Set());
      members.forEach(m => sets.get(key)!.add(m));
      return Promise.resolve(members.length);
    }),
    smembers: jest.fn((key: string) => Promise.resolve([...(sets.get(key) ?? [])])),
    expire: jest.fn(() => Promise.resolve(1)),
    pipeline: jest.fn(() => {
      const ops: Array<() => void> = [];
      const chain = {
        del(...keys: string[]) {
          ops.push(() => keys.forEach(k => store.delete(k)));
          return chain;
        },
        exec: () => {
          ops.forEach(op => op());
          return Promise.resolve([]);
        },
      };
      return chain;
    }),
    multi: jest.fn(() => {
      const ops: Array<() => void> = [];
      const chain = {
        set(key: string, value: string) {
          ops.push(() => store.set(key, value));
          return chain;
        },
        sadd(key: string, ...members: string[]) {
          ops.push(() => {
            if (!sets.has(key)) sets.set(key, new Set());
            members.forEach(m => sets.get(key)!.add(m));
          });
          return chain;
        },
        expire() {
          return chain;
        },
        exec: () => {
          ops.forEach(op => op());
          return Promise.resolve([]);
        },
      };
      return chain;
    }),
    _store: store,
  };

  return redis;
}

describe('RefreshTokenStoreService (#1035)', () => {
  let notificationService: { notifyRefreshTokenReuseDetected: jest.Mock };

  beforeEach(() => {
    notificationService = { notifyRefreshTokenReuseDetected: jest.fn().mockResolvedValue(true) };
  });

  describe('in-memory fallback (no Redis)', () => {
    function build(): RefreshTokenStoreService {
      return new RefreshTokenStoreService(
        null,
        notificationService as unknown as NotificationService,
      );
    }

    it('rotates a valid token', async () => {
      const service = build();
      const token = await service.issueRefreshToken('GADDR', 'fam-1');

      const result = await service.validateAndRotateRefreshToken(token, 'GADDR');

      expect(result.valid).toBe(true);
      expect(result.newToken).toBeDefined();
      expect(result.familyId).toBe('fam-1');
    });

    it('rejects an unknown token without notifying', async () => {
      const service = build();

      const result = await service.validateAndRotateRefreshToken('nope', 'GADDR');

      expect(result.valid).toBe(false);
      expect(notificationService.notifyRefreshTokenReuseDetected).not.toHaveBeenCalled();
    });

    it('detects reuse of an already-rotated token, revokes the family, and notifies the wallet', async () => {
      const service = build();
      const original = await service.issueRefreshToken('GADDR', 'fam-2');

      const first = await service.validateAndRotateRefreshToken(original, 'GADDR');
      expect(first.valid).toBe(true);
      const successor = first.newToken!;

      const replay = await service.validateAndRotateRefreshToken(original, 'GADDR');

      expect(replay.valid).toBe(false);
      expect(replay.shouldRevoke).toBe(true);
      expect(notificationService.notifyRefreshTokenReuseDetected).toHaveBeenCalledWith('GADDR');

      // The whole family — including the still-legitimate successor token — must be revoked.
      const successorCheck = await service.validateAndRotateRefreshToken(successor, 'GADDR');
      expect(successorCheck.valid).toBe(false);
    });

    it('does not throw when no notification service is wired up', async () => {
      const service = new RefreshTokenStoreService(null);
      const original = await service.issueRefreshToken('GADDR', 'fam-3');
      await service.validateAndRotateRefreshToken(original, 'GADDR');

      await expect(service.validateAndRotateRefreshToken(original, 'GADDR')).resolves.toMatchObject(
        { valid: false, shouldRevoke: true },
      );
    });
  });

  describe('Redis-backed', () => {
    function build(redis: ReturnType<typeof buildRedisMock>): RefreshTokenStoreService {
      return new RefreshTokenStoreService(
        redis as unknown as Redis,
        notificationService as unknown as NotificationService,
      );
    }

    it('detects a seeded tombstone and notifies the wallet', async () => {
      const redis = buildRedisMock();
      const service = build(redis);

      redis._store.set(
        'refresh-tombstone:replayed-token',
        JSON.stringify({ address: 'GADDR', familyId: 'fam-redis' }),
      );

      const result = await service.validateAndRotateRefreshToken('replayed-token', 'GADDR');

      expect(result.valid).toBe(false);
      expect(result.shouldRevoke).toBe(true);
      expect(notificationService.notifyRefreshTokenReuseDetected).toHaveBeenCalledWith('GADDR');
    });
  });
});
