import { createHash } from 'crypto';
import { SchemaMigration } from './migration.types';

/** Every method whose source text contributes to a migration's checksum. */
const CHECKSUMMED_METHODS = [
  'expand',
  'contract',
  'rollbackExpand',
  'rollbackContract',
  'countPending',
  'backfillBatch',
  'plannedContractSql',
] as const;

/**
 * Computes a stable content checksum for a registered migration (#882), so an edit to its
 * source made after it was already applied can be detected.
 *
 * Hashes each lifecycle method's compiled source text (`Function.prototype.toString()`)
 * together with the migration's static metadata. `toString()` on a class method returns its
 * full literal source — parameter list and body, as written — so this changes on any edit a
 * reviewer would actually see in a diff, not just when some narrower behavioral test would
 * notice. `plannedContractSql()` is optional on `SchemaMigration`, so its absence is hashed
 * as a distinct literal rather than silently skipped, so adding or removing it also changes
 * the checksum.
 */
export function computeMigrationChecksum(migration: SchemaMigration): string {
  const hash = createHash('sha256');
  hash.update(migration.name).update('\0');
  hash.update(migration.targetTable).update('\0');
  hash.update(migration.description);

  for (const methodName of CHECKSUMMED_METHODS) {
    hash.update('\0');
    const member = (migration as unknown as Record<string, unknown>)[methodName];
    hash.update(typeof member === 'function' ? member.toString() : '<absent>');
  }

  return hash.digest('hex');
}
