import { Redis } from 'ioredis';
import { MigrationStateStore } from './migration-state.store';
import { MigrationRun, MigrationStatus } from './migration.types';

/**
 * Exercises MigrationStateStore.claimAndCreate() against a real Redis server instead of the
 * in-memory fallback Map the rest of this store's specs use.
 *
 * #881 reported that an admin-triggered migration run has no concurrency lock, letting two
 * admins start the same migration simultaneously. claimAndCreate()'s real `SET NX` claim
 * already closes that race (see its doc comment in migration-state.store.ts), and
 * migration-runner.service.spec.ts already proves it holds for two concurrent promises
 * against the in-memory fallback. This file adds the one thing that coverage can't show: the
 * claim holding against the actual Redis transport, including two independent connections
 * (standing in for two separate app instances) racing the same claim — not just a fix, but
 * confirmation that #881 is already fixed.
 *
 * Requires REDIS_URL — CI provides a `redis:7-alpine` service container (see
 * .github/workflows/backend-ci.yml). Skipped locally when REDIS_URL isn't set rather than
 * failing, so `npm test` still works without a local Redis.
 */
const describeIfRedis = process.env.REDIS_URL ? describe : describe.skip;

function buildRun(migrationName: string, runId: string): MigrationRun {
  const now = new Date().toISOString();
  return {
    runId,
    migrationName,
    targetTable: 'widgets',
    status: MigrationStatus.PENDING,
    progress: { totalRows: 0, processedRows: 0, failedRows: 0, batchSize: 10 },
    stepHistory: [],
    dryRun: false,
    createdAt: now,
    updatedAt: now,
  };
}

describeIfRedis('MigrationStateStore.claimAndCreate() (Redis integration, #881)', () => {
  let redis: Redis;
  let store: MigrationStateStore;

  beforeAll(() => {
    redis = new Redis(process.env.REDIS_URL!);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    // Isolate each test from prior runs/tests without touching unrelated keys another
    // suite/process might be using on the same Redis instance.
    const keys = await redis.keys('migration:*');
    if (keys.length > 0) await redis.del(...keys);

    store = new MigrationStateStore(redis);
  });

  it('allows exactly one of two genuinely concurrent claims for the same migration to succeed', async () => {
    const migrationName = 'concurrency-check-migration';
    const runA = buildRun(migrationName, 'run-a');
    const runB = buildRun(migrationName, 'run-b');

    const [resultA, resultB] = await Promise.all([
      store.claimAndCreate(runA),
      store.claimAndCreate(runB),
    ]);

    expect([resultA.claimed, resultB.claimed].filter(Boolean)).toHaveLength(1);

    const winnerRunId = resultA.claimed ? runA.runId : runB.runId;
    const loser = resultA.claimed ? resultB : resultA;
    expect(loser.activeRunId).toBe(winnerRunId);
  });

  it('holds across two independent Redis connections racing the same claim', async () => {
    // Standing in for two separate app instances each handling their own admin request.
    const migrationName = 'cross-connection-concurrency-check';
    const secondRedis = new Redis(process.env.REDIS_URL!);
    const secondStore = new MigrationStateStore(secondRedis);

    try {
      const runA = buildRun(migrationName, 'conn-a-run');
      const runB = buildRun(migrationName, 'conn-b-run');

      const [resultA, resultB] = await Promise.all([
        store.claimAndCreate(runA),
        secondStore.claimAndCreate(runB),
      ]);

      expect([resultA.claimed, resultB.claimed].filter(Boolean)).toHaveLength(1);
    } finally {
      await secondRedis.quit();
    }
  });

  it('persists the created run record for only the winning claim, not the loser', async () => {
    const migrationName = 'persisted-record-check';
    const runA = buildRun(migrationName, 'persist-a');
    const runB = buildRun(migrationName, 'persist-b');

    await Promise.all([store.claimAndCreate(runA), store.claimAndCreate(runB)]);

    const persisted = (await store.findAll()).filter(r => r.migrationName === migrationName);
    expect(persisted).toHaveLength(1);
  });

  it('allows a new claim for the same migration once the active slot is cleared', async () => {
    const migrationName = 'sequential-claims-check';
    const first = buildRun(migrationName, 'seq-1');

    expect((await store.claimAndCreate(first)).claimed).toBe(true);

    await store.clearActive(migrationName);

    const second = buildRun(migrationName, 'seq-2');
    expect((await store.claimAndCreate(second)).claimed).toBe(true);
  });
});
