import { Controller, Get, INestApplication, Req, UseGuards } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from './auth.guard';
import { JwtStrategy } from './jwt.strategy';
import { JWT_ALGORITHM, JWT_AUDIENCE, setTestEnv } from '../config/env.config';
import { Keypair } from '@stellar/stellar-sdk';
import { RefreshTokenStoreService } from './refresh-token-store.service';
import { REDIS_CLIENT } from '../common/redis/redis.constants';

const ADDRESS = Keypair.random().publicKey();

@Controller('protected')
class ProtectedController {
  @Get()
  @UseGuards(JwtAuthGuard)
  getProtected(@Req() req: { user: { address: string; sub: string } }) {
    return req.user;
  }
}

describe('JwtAuthGuard and JwtStrategy real-token flow', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let refreshTokenStore: RefreshTokenStoreService;

  beforeEach(async () => {
    setTestEnv({
      NODE_ENV: 'test',
      JWT_SECRET: 'real-token-test-secret-at-least-16-chars',
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: 'real-token-test-secret-at-least-16-chars',
          signOptions: { algorithm: JWT_ALGORITHM, audience: JWT_AUDIENCE, expiresIn: '1h' },
        }),
      ],
      controllers: [ProtectedController],
      providers: [
        JwtStrategy,
        RefreshTokenStoreService,
        { provide: REDIS_CLIENT, useValue: null },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    jwtService = moduleRef.get(JwtService);
    refreshTokenStore = moduleRef.get(RefreshTokenStoreService);
  });

  afterEach(async () => {
    // setTestEnv only merges — clear this explicitly so a rotation test setting it doesn't
    // leak into the next test's beforeEach (which never sets it back to undefined itself).
    delete process.env.JWT_SECRET_PREVIOUS;
    await app.close();
  });

  it('accepts a real HS256 token and exposes the validated user', async () => {
    const token = jwtService.sign({
      address: ADDRESS,
      sub: ADDRESS,
    });

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect({ address: ADDRESS, sub: ADDRESS, aud: JWT_AUDIENCE });
  });

  // #1038: a token minted for a different audience (or none at all) must not validate here.
  it('rejects a token whose audience does not match this API', async () => {
    const token = jwtService.sign(
      { address: ADDRESS, sub: ADDRESS },
      { audience: 'some-other-api' },
    );

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('rejects a token with no audience claim at all', async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: 'real-token-test-secret-at-least-16-chars',
          signOptions: { algorithm: JWT_ALGORITHM, expiresIn: '1h' },
        }),
      ],
      controllers: [ProtectedController],
      providers: [JwtStrategy, RefreshTokenStoreService, { provide: REDIS_CLIENT, useValue: null }],
    }).compile();
    const appWithoutAudienceDefault = module.createNestApplication();
    await appWithoutAudienceDefault.init();
    const jwtServiceWithoutAudience = module.get(JwtService);
    const token = jwtServiceWithoutAudience.sign({ address: ADDRESS, sub: ADDRESS });

    await request(appWithoutAudienceDefault.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    await appWithoutAudienceDefault.close();
  });

  it('rejects a token signed with a different HMAC algorithm', async () => {
    const token = jwtService.sign(
      { address: ADDRESS, sub: ADDRESS },
      { algorithm: 'HS384' },
    );

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  // #428: during a secret rotation, a token signed with the outgoing secret (now
  // JWT_SECRET_PREVIOUS) must still verify, not just ones signed with the new JWT_SECRET —
  // secretOrKeyProvider tries each configured secret for this reason.
  it('still accepts a token signed with the previous secret during a rotation overlap', async () => {
    const oldSecretToken = jwtService.sign({ address: ADDRESS, sub: ADDRESS });

    setTestEnv({
      NODE_ENV: 'test',
      JWT_SECRET: 'rotated-in-new-secret-at-least-16-chars',
      JWT_SECRET_PREVIOUS: 'real-token-test-secret-at-least-16-chars',
    });

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${oldSecretToken}`)
      .expect(200)
      .expect({ address: ADDRESS, sub: ADDRESS, aud: JWT_AUDIENCE });
  });

  it('rejects a token signed with neither the current nor the previous secret', async () => {
    setTestEnv({
      NODE_ENV: 'test',
      JWT_SECRET: 'rotated-in-new-secret-at-least-16-chars',
      JWT_SECRET_PREVIOUS: 'real-token-test-secret-at-least-16-chars',
    });

    // Signed with a third secret unrelated to either configured one.
    const unrelatedToken = jwtService.sign(
      { address: ADDRESS, sub: ADDRESS },
      { secret: 'a-completely-unrelated-secret-16-chars' },
    );

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${unrelatedToken}`)
      .expect(401);
  });

  // #846: a malformed wallet claim must be a 401, never a 500.
  it('rejects a token whose wallet claim is not a valid Stellar public key with 401', async () => {
    const token = jwtService.sign({ address: 'not-a-key', sub: 'not-a-key' });

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  // #847: once a refresh issues a new access token for the session, the old one is rejected.
  it('rejects an access token superseded by a refresh of the same session', async () => {
    await refreshTokenStore.setActiveAccessJti('session-1', 'jti-a');
    const tokenA = jwtService.sign({ address: ADDRESS, sub: ADDRESS, sid: 'session-1', jti: 'jti-a' });

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    await refreshTokenStore.setActiveAccessJti('session-1', 'jti-b');
    const tokenB = jwtService.sign({ address: ADDRESS, sub: ADDRESS, sid: 'session-1', jti: 'jti-b' });

    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/protected')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
  });
});
