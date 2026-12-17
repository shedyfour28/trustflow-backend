import { computeMigrationChecksum } from './migration-checksum.util';
import { BackfillBatchResult, SchemaMigration } from './migration.types';

class BaseMigration extends SchemaMigration {
  // Typed explicitly as `string` so a subclass can declare a different literal value for
  // the same field (e.g. DifferentTable below) without TS2416 narrowing conflicts.
  readonly name: string = 'checksum-test-migration';
  readonly targetTable: string = 'widgets';
  readonly description: string = 'Adds a column to widgets';

  async expand(): Promise<void> {
    // original implementation
  }

  async countPending(): Promise<number> {
    return 0;
  }

  async backfillBatch(): Promise<BackfillBatchResult> {
    return { processed: 0, failed: 0, done: true };
  }

  async contract(): Promise<void> {}

  async rollbackExpand(): Promise<void> {}

  async rollbackContract(): Promise<void> {}
}

describe('computeMigrationChecksum', () => {
  it('is stable across repeated calls for the same instance', () => {
    const migration = new BaseMigration();

    expect(computeMigrationChecksum(migration)).toBe(computeMigrationChecksum(migration));
  });

  it('is identical for two separate instances of the exact same class', () => {
    expect(computeMigrationChecksum(new BaseMigration())).toBe(
      computeMigrationChecksum(new BaseMigration()),
    );
  });

  it('changes when a lifecycle method body is edited (#882)', () => {
    class EditedExpand extends BaseMigration {
      async expand(): Promise<void> {
        // a genuinely different implementation
        await Promise.resolve();
      }
    }

    expect(computeMigrationChecksum(new EditedExpand())).not.toBe(
      computeMigrationChecksum(new BaseMigration()),
    );
  });

  it('changes when the target table changes', () => {
    class DifferentTable extends BaseMigration {
      readonly targetTable = 'gadgets';
    }

    expect(computeMigrationChecksum(new DifferentTable())).not.toBe(
      computeMigrationChecksum(new BaseMigration()),
    );
  });

  it('changes when the description changes', () => {
    class DifferentDescription extends BaseMigration {
      readonly description = 'A different description';
    }

    expect(computeMigrationChecksum(new DifferentDescription())).not.toBe(
      computeMigrationChecksum(new BaseMigration()),
    );
  });

  it('changes when an optional plannedContractSql() is added', () => {
    class WithPlannedSql extends BaseMigration {
      plannedContractSql(): string[] {
        return ['ALTER TABLE widgets DROP COLUMN legacy'];
      }
    }

    expect(computeMigrationChecksum(new WithPlannedSql())).not.toBe(
      computeMigrationChecksum(new BaseMigration()),
    );
  });

  it('does not change for cosmetic differences that do not touch checksummed methods', () => {
    class WithExtraUnrelatedField extends BaseMigration {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      private readonly unrelatedCounter = 42;
    }

    expect(computeMigrationChecksum(new WithExtraUnrelatedField())).toBe(
      computeMigrationChecksum(new BaseMigration()),
    );
  });
});
