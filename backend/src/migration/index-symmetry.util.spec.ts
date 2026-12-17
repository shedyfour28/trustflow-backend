import {
  findCreatedIndexNames,
  findDroppedIndexNames,
  findIndexesNotRestoredByRollback,
} from './index-symmetry.util';

describe('findDroppedIndexNames', () => {
  it('extracts a plain DROP INDEX statement', () => {
    expect(findDroppedIndexNames(['DROP INDEX idx_escrow_wallet'])).toEqual([
      'idx_escrow_wallet',
    ]);
  });

  it('extracts an index name with IF EXISTS and CONCURRENTLY', () => {
    expect(
      findDroppedIndexNames(['DROP INDEX CONCURRENTLY IF EXISTS idx_escrow_wallet']),
    ).toEqual(['idx_escrow_wallet']);
  });

  it('extracts a quoted index name', () => {
    expect(findDroppedIndexNames(['DROP INDEX "idx_escrow_wallet"'])).toEqual([
      'idx_escrow_wallet',
    ]);
  });

  it('is case-insensitive', () => {
    expect(findDroppedIndexNames(['drop index idx_escrow_wallet'])).toEqual([
      'idx_escrow_wallet',
    ]);
  });

  it('returns an empty array when no statement drops an index', () => {
    expect(findDroppedIndexNames(['ALTER TABLE escrows DROP COLUMN legacy_flag'])).toEqual([]);
  });

  it('extracts multiple index names across statements', () => {
    expect(
      findDroppedIndexNames(['DROP INDEX idx_a', 'DROP INDEX idx_b']),
    ).toEqual(['idx_a', 'idx_b']);
  });
});

describe('findCreatedIndexNames', () => {
  it('extracts a plain CREATE INDEX statement', () => {
    expect(
      findCreatedIndexNames(['CREATE INDEX idx_escrow_wallet ON escrows (wallet_address)']),
    ).toEqual(['idx_escrow_wallet']);
  });

  it('extracts a CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS statement', () => {
    expect(
      findCreatedIndexNames([
        'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_escrow_wallet ON escrows (wallet_address)',
      ]),
    ).toEqual(['idx_escrow_wallet']);
  });

  it('returns an empty array when no statement creates an index', () => {
    expect(findCreatedIndexNames(['ALTER TABLE escrows ADD COLUMN notes TEXT'])).toEqual([]);
  });
});

describe('findIndexesNotRestoredByRollback (#880)', () => {
  it('returns empty when the contract phase drops no index', () => {
    expect(
      findIndexesNotRestoredByRollback(
        ['ALTER TABLE escrows DROP COLUMN legacy_flag'],
        [],
      ),
    ).toEqual([]);
  });

  it('flags a dropped index with no matching rollback statement at all', () => {
    expect(
      findIndexesNotRestoredByRollback(['DROP INDEX idx_escrow_wallet'], []),
    ).toEqual(['idx_escrow_wallet']);
  });

  it('does not flag an index that the rollback recreates', () => {
    expect(
      findIndexesNotRestoredByRollback(
        ['DROP INDEX idx_escrow_wallet'],
        ['CREATE INDEX idx_escrow_wallet ON escrows (wallet_address)'],
      ),
    ).toEqual([]);
  });

  it('flags only the index missing from a rollback that restores some but not all', () => {
    expect(
      findIndexesNotRestoredByRollback(
        ['DROP INDEX idx_a', 'DROP INDEX idx_b'],
        ['CREATE INDEX idx_a ON t (col)'],
      ),
    ).toEqual(['idx_b']);
  });
});
