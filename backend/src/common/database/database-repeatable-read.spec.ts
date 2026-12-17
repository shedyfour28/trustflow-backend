import { DatabaseService } from './database.service';

describe('DatabaseService.withRepeatableReadTransaction (#1062)', () => {
  it('begins with REPEATABLE READ READ ONLY and commits on success', async () => {
    const client = {
      query: jest.fn().mockResolvedValue({ rows: [{ total: 42 }] }),
      release: jest.fn(),
    };
    const pool = {
      connect: jest.fn().mockResolvedValue(client),
    } as any;

    const svc = new DatabaseService(pool, null);
    const value = await svc.withRepeatableReadTransaction(async tx => {
      await tx.query('SELECT count(*) FROM escrows');
      await tx.query('SELECT count(*) FROM milestones');
      return 42;
    });

    expect(value).toBe(42);
    expect(client.query).toHaveBeenNthCalledWith(
      1,
      'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
    );
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back and releases the client when the callback throws', async () => {
    const client = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    };
    const pool = {
      connect: jest.fn().mockResolvedValue(client),
    } as any;

    const svc = new DatabaseService(pool, null);
    await expect(
      svc.withRepeatableReadTransaction(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
