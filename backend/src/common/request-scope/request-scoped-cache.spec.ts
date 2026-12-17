import { RequestScopedCache } from './request-scoped-cache';

describe('RequestScopedCache', () => {
  let cache: RequestScopedCache;

  beforeEach(() => {
    cache = new RequestScopedCache();
  });

  it('calls the factory only once for repeated calls with the same key inside one run()', async () => {
    const factory = jest.fn().mockResolvedValue('result');

    const [a, b] = await cache.run(() =>
      Promise.all([cache.memoize('key', factory), cache.memoize('key', factory)]),
    );

    expect(a).toBe('result');
    expect(b).toBe('result');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('calls the factory again for a different key inside the same run()', async () => {
    const factory = jest.fn().mockResolvedValue('result');

    await cache.run(async () => {
      await cache.memoize('key-a', factory);
      await cache.memoize('key-b', factory);
    });

    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('does not share cached values across separate run() contexts', async () => {
    const factory = jest.fn().mockResolvedValue('result');

    await cache.run(() => cache.memoize('key', factory));
    await cache.run(() => cache.memoize('key', factory));

    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('calls the factory uncached when invoked outside of a run() context', async () => {
    const factory = jest.fn().mockResolvedValue('result');

    await cache.memoize('key', factory);
    await cache.memoize('key', factory);

    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('evicts a rejected call so the next caller gets a fresh attempt instead of the same error', async () => {
    const factory = jest
      .fn()
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce('result');

    const result = await cache.run(async () => {
      await expect(cache.memoize('key', factory)).rejects.toThrow('transient');
      return cache.memoize('key', factory);
    });

    expect(result).toBe('result');
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
