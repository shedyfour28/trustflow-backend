import { resetEnvConfig, validateEnv } from './env.config';

describe('env.config empty secret validation (#1063)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    resetEnvConfig();
  });

  it('rejects an empty string for JWT_SECRET at startup', () => {
    resetEnvConfig();
    process.env.JWT_SECRET = '';
    expect(() => validateEnv()).toThrow(/JWT_SECRET must not be an empty string/);
  });

  it('rejects a whitespace-only string for JWT_SECRET_PREVIOUS at startup', () => {
    resetEnvConfig();
    delete process.env.JWT_SECRET;
    process.env.JWT_SECRET_PREVIOUS = '   ';
    expect(() => validateEnv()).toThrow(/JWT_SECRET_PREVIOUS must not be an empty string/);
  });
});
