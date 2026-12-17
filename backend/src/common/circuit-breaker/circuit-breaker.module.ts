import { Module } from '@nestjs/common';
import { CircuitBreakerService } from './circuit-breaker.service';

@Module({
  providers: [CircuitBreakerService],
  exports: [CircuitBreakerService],
})
export class CircuitBreakerModule {}

import { redactError } from '../logging/redaction';

/** Scrubs secrets from circuit-breaker error logs before emission (#1180). */
export function formatCircuitBreakerError(error: unknown): string {
  return redactError(error);
}
