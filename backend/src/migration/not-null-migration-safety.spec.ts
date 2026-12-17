import { findUnsafeNotNullAdditions } from './destructive-sql.util';

describe('findUnsafeNotNullAdditions (#1061)', () => {
  it('flags ALTER TABLE ADD COLUMN NOT NULL without a DEFAULT', () => {
    const unsafe = 'ALTER TABLE gigs ADD COLUMN priority TEXT NOT NULL;';
    expect(findUnsafeNotNullAdditions([unsafe])).toEqual([unsafe]);
  });

  it('allows nullable column + backfill + SET NOT NULL pattern', () => {
    const safeSteps = [
      'ALTER TABLE gigs ADD COLUMN priority TEXT;',
      "UPDATE gigs SET priority = 'normal' WHERE priority IS NULL;",
      'ALTER TABLE gigs ALTER COLUMN priority SET NOT NULL;',
    ];
    expect(findUnsafeNotNullAdditions(safeSteps)).toEqual([]);
  });

  it('allows ADD COLUMN NOT NULL when a DEFAULT is provided', () => {
    const withDefault = "ALTER TABLE gigs ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';";
    expect(findUnsafeNotNullAdditions([withDefault])).toEqual([]);
  });
});
