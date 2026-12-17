export type AlertDecision = 'fired' | 'reminder' | 'recovered' | 'none';

interface ConditionState {
  unhealthy: boolean;
  lastNotifiedAt: number;
}

/**
 * Tracks per-condition alert state so a caller only notifies on a state transition
 * (healthy→unhealthy, unhealthy→healthy), plus an infrequent reminder while a condition
 * stays unhealthy — not on every poll of whatever evaluates the condition (#890).
 *
 * Each condition is identified by its own `key` (e.g. `redis`, `database`) and tracked
 * independently, so one failing dependency does not affect another's alert cadence.
 */
export class AlertStateTracker {
  private readonly state = new Map<string, ConditionState>();

  constructor(private readonly reminderIntervalMs: number) {}

  /**
   * Feed the current health of `key` for this tick and get back what, if anything, should
   * be notified:
   * - `fired`: condition just became unhealthy (first alert).
   * - `reminder`: condition is still unhealthy and the reminder interval has elapsed.
   * - `recovered`: condition just became healthy again after having been unhealthy.
   * - `none`: no notification is warranted this tick.
   */
  evaluate(key: string, isUnhealthy: boolean, now: number = Date.now()): AlertDecision {
    const prior = this.state.get(key);

    if (!isUnhealthy) {
      if (prior?.unhealthy) {
        this.state.delete(key);
        return 'recovered';
      }
      return 'none';
    }

    if (!prior?.unhealthy) {
      this.state.set(key, { unhealthy: true, lastNotifiedAt: now });
      return 'fired';
    }

    if (now - prior.lastNotifiedAt >= this.reminderIntervalMs) {
      prior.lastNotifiedAt = now;
      return 'reminder';
    }

    return 'none';
  }
}
