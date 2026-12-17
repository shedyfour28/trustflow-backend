import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { config } from '../config/env.config';
import { getStellarConfig } from './stellar.config';
import { buildSorobanServer } from './soroban.helper';

/**
 * Cross-checks the configured network against what each Soroban RPC endpoint itself reports
 * (#901). Nothing in `validateEnv()` can catch a misconfiguration like `STELLAR_NETWORK=PUBLIC`
 * paired with a third-party RPC provider's testnet endpoint — the existing startup validation
 * only pattern-matches `testnet`/`mainnet`/`public` substrings in the URL itself, which a
 * provider's opaque URL may not contain at all. Left unchecked, the app boots fine and the
 * mismatch only surfaces later as a cryptic passphrase-mismatch error on the first real
 * transaction, far from the actual mistake.
 *
 * Runs on `onApplicationBootstrap`, which NestJS resolves before `app.listen()` starts
 * accepting connections, so a mismatch here throws before the app has taken any traffic.
 * `bootstrap()` in `main.ts` already treats any rejection from that stage as fatal
 * (`process.exit(1)`), so throwing is all this needs to do.
 *
 * An endpoint that can't be reached at all is logged and skipped rather than treated as a
 * mismatch — that's a connectivity problem, not a configuration one, and the existing
 * RPC-failover machinery already degrades gracefully around a transiently unreachable
 * endpoint at request time.
 */
@Injectable()
export class NetworkPassphraseCheckService implements OnApplicationBootstrap {
  private readonly logger = new SanitizedLogger(NetworkPassphraseCheckService.name);

  async onApplicationBootstrap(): Promise<void> {
    if (!this.isEnabled()) {
      this.logger.log(
        'Startup network-passphrase check disabled (VALIDATE_NETWORK_ON_STARTUP=false)',
      );
      return;
    }

    const stellarConfig = getStellarConfig();
    const mismatches: string[] = [];

    for (const endpoint of stellarConfig.sorobanRpcEndpoints) {
      let reportedPassphrase: string;
      try {
        reportedPassphrase = (await buildSorobanServer(endpoint).getNetwork()).passphrase;
      } catch (error) {
        this.logger.warn(
          `Could not reach Soroban RPC endpoint to verify its network passphrase at startup — ` +
            `skipping (${error instanceof Error ? error.message : String(error)})`,
        );
        continue;
      }

      if (reportedPassphrase !== stellarConfig.networkPassphrase) {
        mismatches.push(
          `an endpoint reports passphrase "${reportedPassphrase}", expected ` +
            `"${stellarConfig.networkPassphrase}" for STELLAR_NETWORK=${stellarConfig.network}`,
        );
      }
    }

    if (mismatches.length > 0) {
      throw new Error(
        `Network passphrase mismatch between STELLAR_NETWORK and the configured Soroban RPC ` +
          `endpoint(s): ${mismatches.join('; ')}. Refusing to start.`,
      );
    }

    this.logger.log('✓ Soroban RPC endpoint(s) network passphrase matches STELLAR_NETWORK');
  }

  private isEnabled(): boolean {
    if (config.VALIDATE_NETWORK_ON_STARTUP !== undefined) {
      return config.VALIDATE_NETWORK_ON_STARTUP === 'true';
    }
    return config.NODE_ENV !== 'test';
  }
}
