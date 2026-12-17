jest.mock('./stellar.config', () => ({ getStellarConfig: jest.fn() }));
jest.mock('./soroban.helper', () => ({ buildSorobanServer: jest.fn() }));

import { NetworkPassphraseCheckService } from './network-passphrase-check.service';
import { getStellarConfig } from './stellar.config';
import { buildSorobanServer } from './soroban.helper';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { setTestEnv, resetEnvConfig } from '../config/env.config';

const mockGetStellarConfig = getStellarConfig as jest.Mock;
const mockBuildSorobanServer = buildSorobanServer as jest.Mock;

const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
const PUBLIC_PASSPHRASE = 'Public Global Stellar Network ; September 2015';

function stellarConfig(overrides: Partial<ReturnType<typeof getStellarConfig>> = {}) {
  return {
    network: 'TESTNET',
    horizonUrl: 'https://horizon-testnet.stellar.org',
    sorobanRpcUrl: 'https://rpc-1.example.com',
    horizonEndpoints: ['https://horizon-testnet.stellar.org'],
    sorobanRpcEndpoints: ['https://rpc-1.example.com'],
    contractId: '',
    networkPassphrase: TESTNET_PASSPHRASE,
    ...overrides,
  };
}

function serverReturning(passphrase: string | Error) {
  return {
    getNetwork: jest
      .fn()
      .mockImplementation(() =>
        passphrase instanceof Error ? Promise.reject(passphrase) : Promise.resolve({ passphrase }),
      ),
  };
}

describe('NetworkPassphraseCheckService', () => {
  const ORIGINAL_VALIDATE = process.env.VALIDATE_NETWORK_ON_STARTUP;
  const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

  afterEach(() => {
    jest.clearAllMocks();
    if (ORIGINAL_VALIDATE === undefined) delete process.env.VALIDATE_NETWORK_ON_STARTUP;
    else process.env.VALIDATE_NETWORK_ON_STARTUP = ORIGINAL_VALIDATE;
    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
    resetEnvConfig();
    setTestEnv({});
  });

  it('passes silently when every endpoint reports the expected passphrase', async () => {
    setTestEnv({ VALIDATE_NETWORK_ON_STARTUP: 'true' });
    mockGetStellarConfig.mockReturnValue(stellarConfig());
    mockBuildSorobanServer.mockReturnValue(serverReturning(TESTNET_PASSPHRASE));

    await expect(
      new NetworkPassphraseCheckService().onApplicationBootstrap(),
    ).resolves.toBeUndefined();
  });

  it('throws — refusing to boot — when an endpoint reports a different passphrase', async () => {
    setTestEnv({ VALIDATE_NETWORK_ON_STARTUP: 'true' });
    mockGetStellarConfig.mockReturnValue(
      stellarConfig({ network: 'PUBLIC', networkPassphrase: PUBLIC_PASSPHRASE }),
    );
    mockBuildSorobanServer.mockReturnValue(serverReturning(TESTNET_PASSPHRASE));

    await expect(new NetworkPassphraseCheckService().onApplicationBootstrap()).rejects.toThrow(
      /passphrase mismatch/i,
    );
  });

  it('checks every configured endpoint, not just the first', async () => {
    setTestEnv({ VALIDATE_NETWORK_ON_STARTUP: 'true' });
    mockGetStellarConfig.mockReturnValue(
      stellarConfig({
        sorobanRpcEndpoints: ['https://rpc-1.example.com', 'https://rpc-2.example.com'],
      }),
    );
    mockBuildSorobanServer
      .mockReturnValueOnce(serverReturning(TESTNET_PASSPHRASE))
      .mockReturnValueOnce(serverReturning(PUBLIC_PASSPHRASE));

    await expect(new NetworkPassphraseCheckService().onApplicationBootstrap()).rejects.toThrow(
      /passphrase mismatch/i,
    );
    expect(mockBuildSorobanServer).toHaveBeenCalledTimes(2);
  });

  it('treats an unreachable endpoint as a connectivity problem, not a mismatch', async () => {
    setTestEnv({ VALIDATE_NETWORK_ON_STARTUP: 'true' });
    mockGetStellarConfig.mockReturnValue(stellarConfig());
    mockBuildSorobanServer.mockReturnValue(serverReturning(new Error('ETIMEDOUT')));
    const warnSpy = jest
      .spyOn(SanitizedLogger.prototype, 'warn')
      .mockImplementation(() => undefined);

    await expect(
      new NetworkPassphraseCheckService().onApplicationBootstrap(),
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Could not reach'));
    warnSpy.mockRestore();
  });

  it('is skipped when VALIDATE_NETWORK_ON_STARTUP=false', async () => {
    setTestEnv({ VALIDATE_NETWORK_ON_STARTUP: 'false' });

    await new NetworkPassphraseCheckService().onApplicationBootstrap();

    expect(mockGetStellarConfig).not.toHaveBeenCalled();
    expect(mockBuildSorobanServer).not.toHaveBeenCalled();
  });

  it('defaults to skipped under NODE_ENV=test with no explicit override', async () => {
    delete process.env.VALIDATE_NETWORK_ON_STARTUP;
    process.env.NODE_ENV = 'test';
    resetEnvConfig();
    setTestEnv({});

    await new NetworkPassphraseCheckService().onApplicationBootstrap();

    expect(mockGetStellarConfig).not.toHaveBeenCalled();
  });
});
