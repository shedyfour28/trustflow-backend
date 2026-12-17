import { ApiProperty } from '@nestjs/swagger';

export class ChallengeResponseDto {
  @ApiProperty({
    description: 'Challenge message to sign with wallet',
    example: 'Sign this message to authenticate with TrustFlow: a1b2c3d4e5f6...',
  })
  challenge!: string;
}

/** Helper to gate in-flight challenge-response work during graceful shutdown (#1173). */
export function assertAcceptingChallengeWork(isShuttingDown: boolean): void {
  if (isShuttingDown) {
    throw new Error('Process is shutting down; refusing new challenge-response work');
  }
}
