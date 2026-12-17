import { Keypair } from '@stellar/stellar-sdk';
import { isAdminAddress, normalizeAdminAddress, parseAdminAddresses } from './admin-addresses.util';

describe('normalizeAdminAddress', () => {
  const canonical = Keypair.random().publicKey();

  it('leaves an already-canonical address unchanged', () => {
    expect(normalizeAdminAddress(canonical)).toBe(canonical);
  });

  it('upper-cases a lowercase-typed address to the canonical form (#1037)', () => {
    expect(normalizeAdminAddress(canonical.toLowerCase())).toBe(canonical);
  });

  it('normalizes a mixed-case address to the canonical form', () => {
    const mixed = canonical
      .split('')
      .map((char, i) => (i % 2 === 0 ? char.toLowerCase() : char))
      .join('');
    expect(normalizeAdminAddress(mixed)).toBe(canonical);
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeAdminAddress(`  ${canonical}  `)).toBe(canonical);
  });

  it('returns the trimmed input unchanged when it is not a decodable ed25519 public key', () => {
    expect(normalizeAdminAddress('not-an-address')).toBe('not-an-address');
    expect(normalizeAdminAddress('')).toBe('');
  });
});

describe('parseAdminAddresses', () => {
  it('normalizes casing for every entry in the comma-separated list', () => {
    const canonical = Keypair.random().publicKey();
    const addresses = parseAdminAddresses(canonical.toLowerCase());
    expect(addresses.has(canonical)).toBe(true);
  });

  it('deduplicates entries that only differ by casing', () => {
    const canonical = Keypair.random().publicKey();
    const addresses = parseAdminAddresses(`${canonical},${canonical.toLowerCase()}`);
    expect(addresses.size).toBe(1);
  });
});

describe('isAdminAddress', () => {
  it('matches a configured address pasted with different casing than the caller presents', () => {
    const canonical = Keypair.random().publicKey();
    // Simulates the #1037 scenario: config loaded with altered casing (e.g. from a
    // spreadsheet), while the caller's wallet always presents the canonical form.
    expect(isAdminAddress(canonical, canonical.toLowerCase())).toBe(true);
  });

  it('rejects an address that is not on the list regardless of casing', () => {
    const canonical = Keypair.random().publicKey();
    const other = Keypair.random().publicKey();
    expect(isAdminAddress(other, canonical.toLowerCase())).toBe(false);
  });
});
