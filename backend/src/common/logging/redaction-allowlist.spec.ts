import { isSensitiveKey, REDACTED, redactValue, redactWithAllowlist } from './redaction';

describe('redaction coverage & allowlist helper (#1057)', () => {
  it('redacts newly added sensitive DTO fields automatically', () => {
    expect(isSensitiveKey('signingKey')).toBe(true);
    expect(isSensitiveKey('mfaCode')).toBe(true);
    expect(isSensitiveKey('iban')).toBe(true);
    expect(isSensitiveKey('recoveryPhrase')).toBe(true);

    const scrubbed = redactValue({
      escrowId: 'esc-1',
      signingKey: 'SABC123',
      mfaCode: '482910',
      iban: 'DE89370400440532013000',
    }) as Record<string, unknown>;

    expect(scrubbed.escrowId).toBe('esc-1');
    expect(scrubbed.signingKey).toBe(REDACTED);
    expect(scrubbed.mfaCode).toBe(REDACTED);
    expect(scrubbed.iban).toBe(REDACTED);
  });

  it('redactWithAllowlist only exposes explicitly allowlisted non-sensitive fields', () => {
    const dto = {
      id: 'req-1',
      status: 'pending',
      brandNewSecretField: 'super-secret-value',
    };
    expect(redactWithAllowlist(dto, ['id', 'status'])).toEqual({
      id: 'req-1',
      status: 'pending',
      brandNewSecretField: REDACTED,
    });
  });
});
