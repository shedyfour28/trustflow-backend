import { Inject, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { StrKey } from '@stellar/stellar-sdk';
import type { Redis } from 'ioredis';
import { JWT_ALGORITHM, JWT_AUDIENCE, getJwtVerificationSecrets } from '../config/env.config';
import { REDIS_CLIENT } from '../common/redis/redis.constants';
import { isTokenRevoked } from './token-denylist';
import { RefreshTokenStoreService } from './refresh-token-store.service';

export interface JwtPayload {
  address: string;
  sub: string;
  iat: number;
  exp: number;
  /** Set on impersonation sessions: the admin wallet acting as `address` (#944). */
  impersonatedBy?: string;
  /** Session id binding an access token to the refresh-token family that issued it (#847). */
  sid?: string;
  /** Per-access-token id; only the most recently issued `jti` for a `sid` stays valid (#847). */
  jti?: string;
  /**
   * Scopes this token to the API it was minted for, checked here independently of (and in
   * addition to) role-based authorization — e.g. `AdminGuard` — as defense in depth (#1038).
   */
  aud?: string;
}

const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly jwtService: JwtService,
    // Widening this to `| null` (so a test can pass `null` directly) makes TypeScript emit
    // `Object` instead of `RefreshTokenStoreService` as this parameter's design:paramtypes
    // metadata for a union type — Nest's @Optional()-by-type resolution then silently
    // injects nothing instead of the real provider. The explicit @Inject() below resolves
    // by token instead of by that emitted type, so DI still works with the wider type.
    @Optional() @Inject(RefreshTokenStoreService) private readonly refreshTokenStore?: RefreshTokenStoreService | null,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis | null,
  ) {
    super({
      jwtFromRequest: extractBearer,
      ignoreExpiration: false,
      // passport-jwt's actual option is `secretOrKeyProvider` (NOT `secretOrPublicKeyProvider`,
      // which it silently ignores) — using the wrong name here left JwtStrategy unable to
      // construct at all ("JwtStrategy requires a secret or key"), a regression introduced
      // in #428/d649c09 and masked ever since by the unrelated syntax error this change also
      // fixes below (nothing could compile far enough to construct this strategy and hit it).
      //
      // `done`'s second argument becomes the single key jsonwebtoken.verify() is called
      // with next — it never accepts an array, so rotation support (#428) means trying each
      // candidate secret here (ignoring expiration for this trial only; the real check below
      // still enforces it) and handing back whichever one actually verifies the signature.
      secretOrKeyProvider: (_request: any, rawJwtToken: string, done: any) => {
        const secrets = getJwtVerificationSecrets();
        for (const secret of secrets) {
          try {
            this.jwtService.verify(rawJwtToken, { secret, ignoreExpiration: true });
            return done(null, secret);
          } catch {
            // Try the next candidate secret (key rotation overlap).
          }
        }
        done(new Error('No configured JWT secret verifies this token'));
      },
      algorithms: [JWT_ALGORITHM],
      audience: JWT_AUDIENCE,
      passReqToCallback: true,
    });
  }

  async validate(request: any, payload: JwtPayload) {
    // #846: a malformed wallet claim is an authentication failure (401), not a server error.
    if (typeof payload.address !== 'string' || !StrKey.isValidEd25519PublicKey(payload.address)) {
      throw new UnauthorizedException('Invalid wallet address in token');
    }

    // #847: an access token superseded by a refresh of the same session is no longer valid.
    if (
      payload.sid &&
      payload.jti &&
      this.refreshTokenStore &&
      !(await this.refreshTokenStore.isActiveAccessJti(payload.sid, payload.jti))
    ) {
      throw new UnauthorizedException('Token has been superseded by a refresh');
    }

    const token = extractBearer(request);
    if (token && (await isTokenRevoked(this.redis, token))) {
      throw new UnauthorizedException('Token has been revoked');
    }

    return {
      address: payload.address,
      sub: payload.sub,
      // Carried onto `request.user` so a guard like AdminGuard can re-check it independently
      // of the audience check already applied above during token verification (#1038).
      aud: payload.aud,
      ...(payload.impersonatedBy ? { impersonatedBy: payload.impersonatedBy } : {}),
    };
  }
}

/** Default page-size cap for auth list reads (#1178). */
export const DEFAULT_AUTH_LIST_PAGE_SIZE = 50;

export function capAuthListPageSize(requested?: number, max = 100): number {
  if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) {
    return DEFAULT_AUTH_LIST_PAGE_SIZE;
  }
  return Math.min(Math.floor(requested), max);
}
