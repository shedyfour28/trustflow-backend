import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Keypair } from '@stellar/stellar-sdk';
import { AdminGuard } from './admin.guard';
import { AdminAddressRegistryService } from './admin-address-registry.service';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { validateEnv, resetEnvConfig, JWT_AUDIENCE } from '../config/env.config';

/**
 * `aud` defaults to `JWT_AUDIENCE` — standing in for a token JwtAuthGuard's own audience
 * check already passed — so most tests below exercise only the allow-list check AdminGuard
 * itself owns. Pass an explicit `aud` to exercise AdminGuard's independent audience check.
 */
function contextWithAddress(
  address: string | undefined,
  aud: string | undefined = JWT_AUDIENCE,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user: address === undefined ? undefined : { address, aud } }),
    }),
  } as unknown as ExecutionContext;
}

// AdminGuard reads config.ADMIN_ADDRESSES in its constructor, which requires validateEnv()
// to have run first — normally done once in main.ts. Each test below changes
// process.env.ADMIN_ADDRESSES then re-validates so config picks up the new value before
// constructing a fresh guard.
function setAdminAddresses(value: string | undefined): void {
  if (value === undefined) delete process.env.ADMIN_ADDRESSES;
  else process.env.ADMIN_ADDRESSES = value;
  resetEnvConfig();
  validateEnv();
}

describe('AdminGuard', () => {
  const ORIGINAL_ADMIN_ADDRESSES = process.env.ADMIN_ADDRESSES;

  afterEach(() => {
    setAdminAddresses(ORIGINAL_ADMIN_ADDRESSES);
  });

  it('allows a caller whose address is in ADMIN_ADDRESSES', () => {
    setAdminAddresses('GADMIN1,GADMIN2');
    const guard = new AdminGuard();

    expect(guard.canActivate(contextWithAddress('GADMIN2'))).toBe(true);
  });

  it('trims whitespace around each configured address', () => {
    setAdminAddresses(' GADMIN1 , GADMIN2 ');
    const guard = new AdminGuard();

    expect(guard.canActivate(contextWithAddress('GADMIN2'))).toBe(true);
  });

  it('allows a caller whose configured address was pasted with different casing (#1037)', () => {
    // A real Stellar ed25519 public key, since normalizeAdminAddress only recognizes casing
    // variants of a decodable StrKey — 'GADMIN1'-style fixtures elsewhere in this file aren't
    // valid StrKeys, so they round-trip through normalization unchanged instead.
    const canonical = Keypair.random().publicKey();
    setAdminAddresses(canonical.toLowerCase());
    const guard = new AdminGuard();

    expect(guard.canActivate(contextWithAddress(canonical))).toBe(true);
  });

  it('rejects a caller whose address is not in ADMIN_ADDRESSES', () => {
    setAdminAddresses('GADMIN1');
    const guard = new AdminGuard();

    expect(() => guard.canActivate(contextWithAddress('GNOTADMIN'))).toThrow(ForbiddenException);
  });

  it('rejects an unauthenticated caller', () => {
    setAdminAddresses('GADMIN1');
    const guard = new AdminGuard();

    expect(() => guard.canActivate(contextWithAddress(undefined))).toThrow(ForbiddenException);
  });

  it('rejects every caller when ADMIN_ADDRESSES is unset (deny by default)', () => {
    setAdminAddresses(undefined);
    const guard = new AdminGuard();

    expect(() => guard.canActivate(contextWithAddress('GANYONE'))).toThrow(ForbiddenException);
  });

  it('rejects an allow-listed caller whose token carries the wrong (or no) audience claim (#1038)', () => {
    // Defense in depth: even a correctly allow-listed address must not get through on a
    // token that wasn't minted with this API's audience — independent of the role check.
    setAdminAddresses('GADMIN1');
    const guard = new AdminGuard();

    expect(() => guard.canActivate(contextWithAddress('GADMIN1', 'some-other-audience'))).toThrow(
      ForbiddenException,
    );

    // A token with no `aud` claim at all (e.g. one minted before this check existed).
    const contextWithNoAudienceClaim = {
      switchToHttp: () => ({
        getRequest: () => ({ user: { address: 'GADMIN1' } }),
      }),
    } as unknown as ExecutionContext;
    expect(() => guard.canActivate(contextWithNoAudienceClaim)).toThrow(ForbiddenException);
  });

  // ─── With an AdminAddressRegistryService (#904) ────────────────────────────

  describe('with AdminAddressRegistryService', () => {
    function fakeRegistry(admins: Set<string>): AdminAddressRegistryService {
      return {
        envAddressCount: admins.size,
        isAdmin: (address: string) => admins.has(address),
      } as unknown as AdminAddressRegistryService;
    }

    it('delegates membership to the registry instead of the static env snapshot', () => {
      setAdminAddresses('GADMIN1'); // deliberately stale relative to the registry below
      const guard = new AdminGuard(fakeRegistry(new Set(['GRUNTIME-GRANT'])));

      expect(guard.canActivate(contextWithAddress('GRUNTIME-GRANT'))).toBe(true);
    });

    it('rejects an address the registry says is revoked, even though it is in ADMIN_ADDRESSES', () => {
      setAdminAddresses('GADMIN1');
      const guard = new AdminGuard(fakeRegistry(new Set())); // registry reports GADMIN1 as revoked

      expect(() => guard.canActivate(contextWithAddress('GADMIN1'))).toThrow(ForbiddenException);
    });

    it('uses the registry size, not the env snapshot, for the deny-by-default warning', () => {
      setAdminAddresses(undefined);
      const warnSpy = jest
        .spyOn(SanitizedLogger.prototype, 'warn')
        .mockImplementation(() => undefined);

      new AdminGuard(fakeRegistry(new Set(['GRUNTIME-GRANT'])));

      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('every admin route will return 403'),
      );
      warnSpy.mockRestore();
    });
  });
});
