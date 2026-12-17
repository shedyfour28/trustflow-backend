import { AlertStateTracker } from './alert-state-tracker';

describe('AlertStateTracker', () => {
  it('fires once on the initial transition to unhealthy, not on every poll', () => {
    const tracker = new AlertStateTracker(60_000);

    expect(tracker.evaluate('redis', true, 0)).toBe('fired');
    expect(tracker.evaluate('redis', true, 1_000)).toBe('none');
    expect(tracker.evaluate('redis', true, 2_000)).toBe('none');
  });

  it('sends a reminder once the reminder interval elapses while still unhealthy', () => {
    const tracker = new AlertStateTracker(60_000);

    expect(tracker.evaluate('redis', true, 0)).toBe('fired');
    expect(tracker.evaluate('redis', true, 59_999)).toBe('none');
    expect(tracker.evaluate('redis', true, 60_000)).toBe('reminder');
    expect(tracker.evaluate('redis', true, 60_001)).toBe('none');
    expect(tracker.evaluate('redis', true, 120_000)).toBe('reminder');
  });

  it('reports recovery exactly once when the condition clears', () => {
    const tracker = new AlertStateTracker(60_000);

    tracker.evaluate('redis', true, 0);
    expect(tracker.evaluate('redis', false, 5_000)).toBe('recovered');
    expect(tracker.evaluate('redis', false, 6_000)).toBe('none');
  });

  it('fires again if the condition flaps back to unhealthy after recovering', () => {
    const tracker = new AlertStateTracker(60_000);

    tracker.evaluate('redis', true, 0);
    tracker.evaluate('redis', false, 1_000);
    expect(tracker.evaluate('redis', true, 2_000)).toBe('fired');
  });

  it('never alerts for a condition that stays healthy', () => {
    const tracker = new AlertStateTracker(60_000);

    expect(tracker.evaluate('redis', false, 0)).toBe('none');
    expect(tracker.evaluate('redis', false, 1_000)).toBe('none');
  });

  it('tracks each condition key independently', () => {
    const tracker = new AlertStateTracker(60_000);

    expect(tracker.evaluate('redis', true, 0)).toBe('fired');
    expect(tracker.evaluate('database', true, 0)).toBe('fired');
    expect(tracker.evaluate('redis', true, 1_000)).toBe('none');
    expect(tracker.evaluate('database', false, 1_000)).toBe('recovered');
    expect(tracker.evaluate('redis', true, 1_000)).toBe('none');
  });
});
