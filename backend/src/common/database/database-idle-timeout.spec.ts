import { buildPoolConfig, DEFAULT_IDLE_TIMEOUT_MS } from './database.module';

describe('DatabaseModule pool idle timeout & keepalive (#1059)', () => {
  it('defaults idleTimeoutMillis safely below 30s proxy keepalive and enables TCP keepAlive', () => {
    expect(DEFAULT_IDLE_TIMEOUT_MS).toBeLessThanOrEqual(15_000);

    const cfg = buildPoolConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@proxy.internal:5432/trustflow',
    });

    expect(cfg).not.toBeNull();
    expect(cfg?.idleTimeoutMillis).toBe(DEFAULT_IDLE_TIMEOUT_MS);
    expect(cfg?.keepAlive).toBe(true);
    expect(cfg?.keepAliveInitialDelayMillis).toBeGreaterThan(0);
  });
});
