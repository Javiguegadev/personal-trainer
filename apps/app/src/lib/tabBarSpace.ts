import { useSyncExternalStore } from 'react';

/**
 * The room the floating tab bar takes at the bottom, as measured: it grows with large text (spec 037
 * AC6). The tab screens leave it under their last row and their toasts.
 */
let space = 96;
const listeners = new Set<() => void>();

export function setTabBarSpace(next: number): void {
  if (Math.abs(next - space) < 1) return;
  space = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => space;

export function useTabBarSpace(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
