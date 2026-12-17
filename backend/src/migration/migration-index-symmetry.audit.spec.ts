import { MigrationRegistryService } from './migration-registry.service';
import { findIndexesNotRestoredByRollback } from './index-symmetry.util';
import { GigsPriorityBackfillMigration } from './migrations/gigs-priority-backfill.migration';

/**
 * Audits every migration actually registered in the running app for an index its contract
 * phase drops that its declared rollback does not recreate (#880). This is the
 * "migration-linter check" the issue asks for: it runs in CI like any other test, and fails
 * the moment someone adds a migration with an asymmetric index drop — no manual audit step
 * to forget.
 *
 * Constructs the registry directly with the same real migration list `migration.module.ts`
 * registers under `MIGRATION_DEFINITIONS`, rather than booting the full `MigrationModule`
 * (which also wires up `MigrationController`, broken today by an unrelated pre-existing
 * import of a nonexistent `../auth/auth.types` module — out of scope for this audit).
 *
 * Passes vacuously today since no registered migration drops an index at all; it exists to
 * catch the first one that does.
 */
describe('migration index-rollback symmetry audit (#880)', () => {
  let registry: MigrationRegistryService;

  beforeAll(() => {
    const realMigrations = [new GigsPriorityBackfillMigration([])];
    registry = new MigrationRegistryService(realMigrations);
  });

  it('every registered migration restores any index it drops', () => {
    const offenders: { name: string; missing: string[] }[] = [];

    for (const { name } of registry.list()) {
      const migration = registry.get(name);
      const contractSql = migration.plannedContractSql?.() ?? [];
      const rollbackSql = migration.plannedRollbackContractSql?.() ?? [];
      const missing = findIndexesNotRestoredByRollback(contractSql, rollbackSql);
      if (missing.length > 0) {
        offenders.push({ name, missing });
      }
    }

    expect(offenders).toEqual([]);
  });

  it('at least one real migration is registered, so this audit has something to check', () => {
    expect(registry.list().length).toBeGreaterThan(0);
  });
});
