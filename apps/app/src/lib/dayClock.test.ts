import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_CLOCK_TICK_MS, createDayClock } from './dayClock';

function setup() {
  let resume: (() => void) | null = null;
  const onResume = vi.fn((callback: () => void) => {
    resume = callback;
    return () => {
      resume = null;
    };
  });
  const clock = createDayClock({ onResume });
  return { clock, onResume, resume: () => resume?.() };
}

describe('day clock (a tab left open overnight moves to the new day)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 23, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('takes a new reading when the app comes back to the front', () => {
    const { clock, resume } = setup();
    const listener = vi.fn();
    clock.subscribe(listener);
    listener.mockClear();

    // The app sleeps in the background (no timers run there) and opens the next morning.
    vi.setSystemTime(new Date(2026, 11, 8, 8, 30));
    expect(clock.now().getDate()).toBe(7);
    resume();
    expect(clock.now().getDate()).toBe(8);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reads the clock every minute while the app is in front', () => {
    const { clock } = setup();
    clock.subscribe(() => {});
    vi.advanceTimersByTime(60 * 60_000);
    expect(clock.now()).toEqual(new Date(2026, 11, 8, 0, 0));
    vi.advanceTimersByTime(DAY_CLOCK_TICK_MS - 1);
    expect(clock.now()).toEqual(new Date(2026, 11, 8, 0, 0));
  });

  it('takes a new reading for the first listener after none', () => {
    const { clock } = setup();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 0));
    const unsubscribe = clock.subscribe(() => {});
    expect(clock.now()).toEqual(new Date(2026, 11, 8, 9, 0));
    unsubscribe();
  });

  it('stops listening when the last screen leaves', () => {
    const { clock, onResume } = setup();
    const first = clock.subscribe(() => {});
    const second = clock.subscribe(() => {});
    expect(onResume).toHaveBeenCalledTimes(1);
    first();
    expect(vi.getTimerCount()).toBe(1);
    second();
    expect(vi.getTimerCount()).toBe(0);
  });
});
