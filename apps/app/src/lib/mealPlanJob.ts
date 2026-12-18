import { useSyncExternalStore } from 'react';

/**
 * The AI menu this device asked for and has not shown yet (spec 025 part c): set once its job is
 * known, cleared when the menu screen shows its outcome, when it is cancelled, or when Today's card is
 * dismissed. Today follows it while it runs, so leaving the wait never loses the menu; after a restart
 * the unseen list of the API tells instead (spec 028 AC4).
 */
let current: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
}

export function followMealPlanJob(id: string): void {
  set(id);
}

/** Only that job: another one followed since stays. */
export function forgetMealPlanJob(id: string): void {
  if (current === id) set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): string | null => current;

export function useFollowedMealPlanJob(): string | null {
  return useSyncExternalStore(subscribe, read, read);
}
