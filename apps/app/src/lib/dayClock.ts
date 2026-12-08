/** How often the clock is read while the app is in front: the day moves at most this late. */
export const DAY_CLOCK_TICK_MS = 60_000;

export type DayClock = {
  /** The time the screens read "today" from: refreshed, not live, so every screen agrees. */
  now: () => Date;
  subscribe: (listener: () => void) => () => void;
};

/**
 * A shared clock for "today". It is read again every minute while a screen listens and as soon as the
 * app comes back to the front (`onResume`), so a screen left open overnight moves to the new day
 * instead of keeping the day it opened on. Listeners hear every reading; `useSyncExternalStore`
 * re-renders a screen only when its date string changes.
 */
export function createDayClock({
  read = () => new Date(),
  onResume,
}: {
  read?: () => Date;
  /** Calls back when the app returns to the front; returns its unsubscribe. */
  onResume: (callback: () => void) => () => void;
}): DayClock {
  let current = read();
  const listeners = new Set<() => void>();
  let stop: (() => void) | null = null;

  const tick = () => {
    current = read();
    listeners.forEach((listener) => listener());
  };

  const start = () => {
    const interval = setInterval(tick, DAY_CLOCK_TICK_MS);
    const unsubscribe = onResume(tick);
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  };

  return {
    now: () => current,
    subscribe(listener) {
      listeners.add(listener);
      if (!stop) {
        stop = start();
        // Nobody listened, so the last reading may be old: take a new one.
        tick();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && stop) {
          stop();
          stop = null;
        }
      };
    },
  };
}
