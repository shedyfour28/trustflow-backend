import { join } from 'path';
import { resolveDotEnvCandidates } from './load-dotenv';

describe('resolveDotEnvCandidates precedence order (#1064)', () => {
  it('orders environment-specific overrides ahead of base .env and root .env', () => {
    const cwd = '/app/backend';
    const candidates = resolveDotEnvCandidates(cwd, 'staging');
    expect(candidates).toEqual([
      join(cwd, '.env.staging.local'),
      join(cwd, '.env.staging'),
      join(cwd, '.env.local'),
      join(cwd, '.env'),
      join(cwd, '..', '.env'),
    ]);
  });

  it('omits env-specific files when NODE_ENV is unset', () => {
    const cwd = '/app/backend';
    expect(resolveDotEnvCandidates(cwd, undefined)).toEqual([
      join(cwd, '.env.local'),
      join(cwd, '.env'),
      join(cwd, '..', '.env'),
    ]);
  });
});
