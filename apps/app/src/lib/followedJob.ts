import { useSyncExternalStore } from 'react';

/**
 * The AI job of a kind this device asked for and has not shown yet (spec 025 part c, spec 030): set
 * once its job is known, cleared when its screen shows the outcome, when it is cancelled, or when
 * Today's card is dismissed. Today follows it while it runs, so leaving the wait never loses it; after a
 * restart the unseen list of the API tells instead (spec 028 AC4).
 */
export function createFollowedJob() {
  let current: string | null = null;
  const listeners = new Set<() => void>();
  const set = (next: string | null) => {
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const read = (): string | null => current;
  return {
    follow: (id: string): void => set(id),
    /** Only that job: another one followed since stays. */
    forget: (id: string): void => {
      if (current === id) set(null);
    },
    useFollowed: (): string | null => useSyncExternalStore(subscribe, read, read),
  };
}
