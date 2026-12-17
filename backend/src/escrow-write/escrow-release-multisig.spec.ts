import { BadRequestException } from '@nestjs/common';
import { EscrowReleaseTransactionBuilderService } from './escrow-release-transaction-builder.service';
import { RequestScopedCache } from '../common/request-scope/request-scoped-cache';

describe('EscrowReleaseTransactionBuilderService multi-sig guard (#1082)', () => {
  const stellarConfig = {
    network: 'TESTNET',
    networkPassphrase: 'Test SDF Network ; September 2015',
    contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
  } as any;

  it('rejects a 2-of-3 multi-signature source account upfront with BadRequestException', async () => {
    const source = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    const rpcServer = {
      getAccount: jest.fn().mockResolvedValue({
        accountId: () => source,
        sequenceNumber: () => '1',
        incrementSequenceNumber: jest.fn(),
        thresholds: { low_threshold: 1, med_threshold: 2, high_threshold: 2 },
        signers: [
          { key: source, weight: 1 },
          { key: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', weight: 1 },
          { key: 'GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC', weight: 1 },
        ],
      }),
      simulateTransaction: jest.fn(),
    } as any;

    const service = new EscrowReleaseTransactionBuilderService(
      rpcServer,
      stellarConfig,
      new RequestScopedCache(),
    );

    await expect(service.buildRelease('escrow-1', source)).rejects.toThrow(BadRequestException);
    expect(rpcServer.simulateTransaction).not.toHaveBeenCalled();
  });

  it('rejects when medium threshold exceeds master key weight', async () => {
    const source = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    const rpcServer = {
      getAccount: jest.fn().mockResolvedValue({
        accountId: () => source,
        sequenceNumber: () => '1',
        incrementSequenceNumber: jest.fn(),
        thresholds: { low_threshold: 1, med_threshold: 3, high_threshold: 3 },
        signers: [{ key: source, weight: 1 }],
      }),
      simulateTransaction: jest.fn(),
    } as any;

    const service = new EscrowReleaseTransactionBuilderService(
      rpcServer,
      stellarConfig,
      new RequestScopedCache(),
    );

    await expect(service.buildRelease('escrow-2', source)).rejects.toThrow(/Multi-signature/i);
  });
});
