import { buildProviderErrorMessage } from './provider-error.util';

describe('buildProviderErrorMessage', () => {
  it('includes the status code with no body snippet when the response body is empty', () => {
    expect(buildProviderErrorMessage('Pinata', 500, '')).toBe(
      'Pinata request failed with status 500',
    );
  });

  it('includes a plain-text validation message verbatim', () => {
    expect(buildProviderErrorMessage('Pinata', 413, 'File exceeds maximum size of 100MB')).toBe(
      'Pinata request failed with status 413: File exceeds maximum size of 100MB',
    );
  });

  it('redacts an Authorization header echoed back in the response body (#879)', () => {
    const body = JSON.stringify({
      error: 'Validation failed',
      receivedHeaders: { Authorization: 'Bearer sk_live_abc123supersecretjwt' },
    });

    const message = buildProviderErrorMessage('Pinata', 400, body);

    expect(message).not.toContain('sk_live_abc123supersecretjwt');
    expect(message).toContain('[REDACTED]');
  });

  it('redacts a bare bearer token even without surrounding JSON structure', () => {
    const message = buildProviderErrorMessage(
      'Infura',
      401,
      'rejected: Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
    );

    expect(message).not.toContain('eyJhbGciOiJIUzI1NiJ9.payload.sig');
  });

  it('redacts a key=value shaped credential in the body', () => {
    const message = buildProviderErrorMessage('web3.storage', 403, 'api_key=sk_live_9999 invalid');

    expect(message).not.toContain('sk_live_9999');
    expect(message).toContain('[REDACTED]');
  });

  it('truncates an oversized response body before it reaches the message', () => {
    const hugeBody = 'x'.repeat(10_000);

    const message = buildProviderErrorMessage('Pinata', 500, hugeBody);

    expect(message.length).toBeLessThan(600);
  });
});
