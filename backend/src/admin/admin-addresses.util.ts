import { StrKey } from '@stellar/stellar-sdk';

/**
 * Normalizes a Stellar ed25519 public key to its canonical (uppercase) StrKey encoding.
 *
 * StrKey addresses are single-case by spec, but a config value pasted from a source that
 * alters casing (e.g. a spreadsheet auto-capitalizing text) no longer compares equal, with a
 * plain `===`/`Set.has`, to the canonical address a wallet actually presents at request time
 * — silently locking out a validly-cased admin wallet (#1037). Round-tripping through
 * StrKey's decode/encode recovers the one canonical form every comparison should use.
 *
 * Returns the trimmed input unchanged if it isn't decodable as an ed25519 public key at all,
 * so a malformed entry still ends up in the allow-list verbatim (comparing unequal to
 * everything, same as today) rather than being silently dropped.
 */
export function normalizeAdminAddress(address: string): string {
  const trimmed = address.trim();
  try {
    return StrKey.encodeEd25519PublicKey(StrKey.decodeEd25519PublicKey(trimmed.toUpperCase()));
  } catch {
    return trimmed;
  }
}

/** Parses a comma-separated ADMIN_ADDRESSES value into a normalized, deduplicated set. */
export function parseAdminAddresses(adminAddressesCsv: string | undefined): Set<string> {
  return new Set(
    (adminAddressesCsv ?? '')
      .split(',')
      .map(address => normalizeAdminAddress(address))
      .filter(Boolean),
  );
}

/** Whether `address` is allow-listed in a comma-separated ADMIN_ADDRESSES value. */
export function isAdminAddress(
  address: string | undefined,
  adminAddressesCsv: string | undefined,
): boolean {
  return (
    !!address && parseAdminAddresses(adminAddressesCsv).has(normalizeAdminAddress(address))
  );
}
