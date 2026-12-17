import { resolveLogFormat, SanitizedLogger } from './sanitized-logger';

describe('SanitizedLogger explicit LOG_FORMAT (#1058)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('defaults to json in production regardless of TTY', () => {
    expect(resolveLogFormat({ NODE_ENV: 'production' })).toBe('json');
    expect(resolveLogFormat({ NODE_ENV: 'development', LOG_FORMAT: 'json' })).toBe('json');
    expect(resolveLogFormat({ NODE_ENV: 'production', LOG_FORMAT: 'pretty' })).toBe('pretty');
  });

  it('writes single-line structured JSON to stdout when LOG_FORMAT=json', () => {
    process.env.LOG_FORMAT = 'json';
    const writeSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);

    const logger = new SanitizedLogger('TestContext');
    logger.log('hello structured world');

    expect(writeSpy).toHaveBeenCalledTimes(1);
    const written = String(writeSpy.mock.calls[0][0]);
    const parsed = JSON.parse(written.trim());
    expect(parsed.level).toBe('log');
    expect(parsed.context).toBe('TestContext');
    expect(parsed.message).toBe('hello structured world');
  });
});
