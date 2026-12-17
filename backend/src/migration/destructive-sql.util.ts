/**
 * Matches the destructive DDL operations a schema migration's contract phase could run:
 * dropping a column, dropping a table, or truncating one. Deliberately conservative (a
 * simple keyword match, not a full SQL parser) — false positives just mean an extra
 * confirmation step, while false negatives would defeat the whole safety gate (#971).
 */
const DESTRUCTIVE_SQL_PATTERN = /\bDROP\s+COLUMN\b|\bDROP\s+TABLE\b|\bTRUNCATE\b/i;

/** Returns the subset of `statements` that look like a destructive DDL operation. */
export function findDestructiveStatements(statements: string[]): string[] {
  return statements.filter(sql => DESTRUCTIVE_SQL_PATTERN.test(sql));
}

/**
 * Matches `ALTER TABLE ... ADD [COLUMN] ... NOT NULL` statements that do NOT
 * provide a `DEFAULT` value (#1061). Running such a migration directly against
 * any non-empty table fails with `null value in column violates not-null constraint`.
 * Safe pattern: add nullable -> backfill existing rows -> ALTER COLUMN ... SET NOT NULL.
 */
const ADD_NOT_NULL_WITHOUT_DEFAULT_PATTERN =
  /\bALTER\s+TABLE\b[\s\S]*?\bADD\s+(?:COLUMN\s+)?[^;]*?\bNOT\s+NULL\b/i;
const HAS_DEFAULT_PATTERN = /\bDEFAULT\b/i;

/** Returns statements that add a NOT NULL column without a DEFAULT or backfill step. */
export function findUnsafeNotNullAdditions(statements: string[]): string[] {
  return statements.filter(
    sql => ADD_NOT_NULL_WITHOUT_DEFAULT_PATTERN.test(sql) && !HAS_DEFAULT_PATTERN.test(sql),
  );
}
