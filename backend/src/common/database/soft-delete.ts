/**
 * Shared soft-delete helper for queries and in-memory stores.
 * Ensures consistent exclusion of soft-deleted rows (deletedAt IS NOT NULL).
 */
export interface SoftDeletable {
  deletedAt?: string | Date | null;
}

/**
 * Filter an array of items to exclude soft-deleted records.
 */
export function excludeSoftDeleted<T extends SoftDeletable>(items: T[]): T[] {
  return items.filter(item => item.deletedAt === undefined || item.deletedAt === null);
}

/**
 * Applies a WHERE deleted_at IS NULL clause to an SQL query string.
 */
export function withSoftDeleteFilter(sqlQuery: string, tableAlias = ''): string {
  const col = tableAlias ? `${tableAlias}.deleted_at` : 'deleted_at';
  const condition = `${col} IS NULL`;
  return sqlQuery.toLowerCase().includes('where')
    ? `${sqlQuery} AND ${condition}`
    : `${sqlQuery} WHERE ${condition}`;
}

export interface CascadeChildSpec {
  table: string;
  foreignKeyColumn: string;
}

/**
 * Soft-deletes a parent record and cascades the same `deletedAt` timestamp
 * to all dependent child collections so orphaned child records do not remain
 * visible in direct child-table queries (#1060).
 */
export function cascadeSoftDelete<
  TParent extends SoftDeletable & { id: string },
  TChild extends SoftDeletable,
>(
  parent: TParent,
  childCollections: Array<{ items: TChild[]; foreignKey: keyof TChild }>,
  deletedAt: string = new Date().toISOString(),
): { parent: TParent; cascadedCount: number } {
  parent.deletedAt = deletedAt;
  let cascadedCount = 0;

  for (const { items, foreignKey } of childCollections) {
    for (const child of items) {
      if (child[foreignKey] === (parent.id as unknown) && !child.deletedAt) {
        child.deletedAt = deletedAt;
        cascadedCount += 1;
      }
    }
  }

  return { parent, cascadedCount };
}

/**
 * Builds parameterized SQL statements to soft-delete a parent row and cascade
 * `deleted_at` to dependent child tables within a single transaction (#1060).
 */
export function buildCascadeSoftDeleteStatements(
  parentTable: string,
  children: CascadeChildSpec[],
): string[] {
  const statements = children.map(
    child =>
      `UPDATE ${child.table} SET deleted_at = $2 WHERE ${child.foreignKeyColumn} = $1 AND deleted_at IS NULL`,
  );
  statements.push(
    `UPDATE ${parentTable} SET deleted_at = $2 WHERE id = $1 AND deleted_at IS NULL`,
  );
  return statements;
}
