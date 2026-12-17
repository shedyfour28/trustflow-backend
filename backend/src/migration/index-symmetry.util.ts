/**
 * Detects an index a migration's contract phase drops without its declared rollback
 * recreating it (#880) — so a rollback would leave the schema in a degraded,
 * missing-index state. Same deliberately-conservative keyword-match approach as
 * destructive-sql.util.ts: a false positive just means naming the matched statement
 * explicitly in `plannedRollbackContractSql()`, while a false negative would defeat the
 * whole point of the check.
 *
 * Both patterns are checked against `plannedContractSql()`/`plannedRollbackContractSql()` —
 * advisory metadata declared by the migration, not the live SQL executed by
 * `contract()`/`rollbackContract()`. No migration in this codebase drops an index today
 * (verified by inspecting every registered migration), so this exists purely to catch a
 * future one introducing an asymmetric index drop, in `migration-index-symmetry.audit.spec.ts`.
 */
const DROP_INDEX_PATTERN = /\bDROP\s+INDEX\b\s+(?:CONCURRENTLY\s+)?(?:IF\s+EXISTS\s+)?["']?([\w.]+)["']?/gi;
const CREATE_INDEX_PATTERN =
  /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?["']?([\w.]+)["']?/gi;

function extractIndexNames(statements: string[], pattern: RegExp): string[] {
  const names: string[] = [];
  for (const statement of statements) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(statement)) !== null) {
      names.push(match[1]);
    }
  }
  return names;
}

/** Index names dropped by `statements` (a migration's contract-phase DDL). */
export function findDroppedIndexNames(statements: string[]): string[] {
  return extractIndexNames(statements, DROP_INDEX_PATTERN);
}

/** Index names (re)created by `statements` (a migration's rollback-phase DDL). */
export function findCreatedIndexNames(statements: string[]): string[] {
  return extractIndexNames(statements, CREATE_INDEX_PATTERN);
}

/**
 * Returns the names of indexes `contractSql` drops that `rollbackSql` does not recreate.
 * Empty when `contractSql` drops no index, regardless of `rollbackSql` — nothing to restore.
 */
export function findIndexesNotRestoredByRollback(
  contractSql: string[],
  rollbackSql: string[],
): string[] {
  const dropped = findDroppedIndexNames(contractSql);
  const restored = new Set(findCreatedIndexNames(rollbackSql));
  return dropped.filter(name => !restored.has(name));
}
