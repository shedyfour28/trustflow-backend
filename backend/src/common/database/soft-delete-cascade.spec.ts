import {
  buildCascadeSoftDeleteStatements,
  cascadeSoftDelete,
  excludeSoftDeleted,
} from './soft-delete';

describe('soft-delete cascade helpers (#1060)', () => {
  it('propagates deletedAt from a soft-deleted parent gig to dependent applications', () => {
    const gig = { id: 'gig-1', deletedAt: null as string | null };
    const applications = [
      { id: 'app-1', gigId: 'gig-1', deletedAt: null as string | null },
      { id: 'app-2', gigId: 'gig-2', deletedAt: null as string | null },
    ];

    const result = cascadeSoftDelete(
      gig,
      [{ items: applications, foreignKey: 'gigId' }],
      '2026-12-17T00:00:00.000Z',
    );

    expect(result.cascadedCount).toBe(1);
    expect(gig.deletedAt).toBe('2026-12-17T00:00:00.000Z');
    expect(excludeSoftDeleted(applications).map(a => a.id)).toEqual(['app-2']);
  });

  it('generates child-first cascade SQL statements', () => {
    const stmts = buildCascadeSoftDeleteStatements('gigs', [
      { table: 'applications', foreignKeyColumn: 'gig_id' },
      { table: 'deliverables', foreignKeyColumn: 'gig_id' },
    ]);
    expect(stmts).toHaveLength(3);
    expect(stmts[0]).toContain('UPDATE applications SET deleted_at = $2 WHERE gig_id = $1');
    expect(stmts[2]).toContain('UPDATE gigs SET deleted_at = $2 WHERE id = $1');
  });
});
