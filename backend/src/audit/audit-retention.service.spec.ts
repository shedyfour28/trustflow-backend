import type { DatabaseService } from '../common/database/database.service';
import { AuditRetentionService } from './audit-retention.service';
import { setTestEnv, resetEnvConfig } from '../config/env.config';

describe('AuditRetentionService (#1032)', () => {
  afterEach(() => {
    resetEnvConfig();
  });

  it('is a no-op when the database is not configured', async () => {
    const mockDb = { isConfigured: false, query: jest.fn() };
    const service = new AuditRetentionService(mockDb as unknown as DatabaseService);

    const archived = await service.archiveOldEntries();

    expect(archived).toBe(0);
    expect(mockDb.query).not.toHaveBeenCalled();
  });

  it('moves rows older than the retention window into the archive table in one batch', async () => {
    setTestEnv({ AUDIT_LOG_RETENTION_DAYS: '180', AUDIT_LOG_ARCHIVE_BATCH_SIZE: '500' });
    const mockDb = {
      isConfigured: true,
      query: jest.fn().mockResolvedValueOnce({ rowCount: 3, rows: [] }),
    };
    const service = new AuditRetentionService(mockDb as unknown as DatabaseService);

    const archived = await service.archiveOldEntries();

    expect(archived).toBe(3);
    const [sql, params] = mockDb.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO audit_logs_archive');
    expect(sql).toContain('DELETE FROM audit_logs');
    expect(params[1]).toBe(500);
  });

  it('loops in batches until a short batch signals the sweep has drained', async () => {
    setTestEnv({ AUDIT_LOG_RETENTION_DAYS: '180', AUDIT_LOG_ARCHIVE_BATCH_SIZE: '2' });
    const mockDb = {
      isConfigured: true,
      query: jest
        .fn()
        .mockResolvedValueOnce({ rowCount: 2, rows: [] })
        .mockResolvedValueOnce({ rowCount: 2, rows: [] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] }),
    };
    const service = new AuditRetentionService(mockDb as unknown as DatabaseService);

    const archived = await service.archiveOldEntries();

    expect(archived).toBe(5);
    expect(mockDb.query).toHaveBeenCalledTimes(3);
  });

  it('stops and logs rather than throwing when a batch query fails', async () => {
    setTestEnv({ AUDIT_LOG_RETENTION_DAYS: '180', AUDIT_LOG_ARCHIVE_BATCH_SIZE: '500' });
    const mockDb = {
      isConfigured: true,
      query: jest.fn().mockRejectedValueOnce(new Error('db down')),
    };
    const service = new AuditRetentionService(mockDb as unknown as DatabaseService);

    await expect(service.archiveOldEntries()).resolves.toBe(0);
  });
});
