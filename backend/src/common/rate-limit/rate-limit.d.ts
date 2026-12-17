import 'ioredis';

declare module 'ioredis' {
  interface Redis {
    rateLimitCheck(
      bucketKey: string,
      lockoutKey: string,
      abuseKey: string,
      idempotencyKey: string,
      capacity: number,
      refillMs: number,
      bucketTtlMs: number,
      abuseWindowMs: number,
      abuseWindowSeconds: number,
      abuseThreshold: number,
      lockoutSeconds: number,
      member: string,
      idempotencyTtlSeconds: number,
    ): Result<[number, number], Context>;
  }

  interface ChainableCommander {
    rateLimitCheck(
      bucketKey: string,
      lockoutKey: string,
      abuseKey: string,
      idempotencyKey: string,
      capacity: number,
      refillMs: number,
      bucketTtlMs: number,
      abuseWindowMs: number,
      abuseWindowSeconds: number,
      abuseThreshold: number,
      lockoutSeconds: number,
      member: string,
      idempotencyTtlSeconds: number,
    ): ChainableCommander;
  }
}
