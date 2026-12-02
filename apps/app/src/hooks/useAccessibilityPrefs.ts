import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';
import { watchScreenReader } from '@/lib/screenReader';

type Preference = 'reduceMotion' | 'screenReader';

/**
 * The device's accessibility preferences, read once when the app starts and kept up to date, so a
 * component knows them on its first render (an answer must not start an animation it then drops). On
 * the web, reduced motion follows `prefers-reduced-motion`; a screen reader cannot be detected there
 * (`lib/screenReader.web.ts`), so it reads false.
 */
const values: Record<Preference, boolean> = { reduceMotion: false, screenReader: false };
const listeners = new Set<() => void>();

function set(preference: Preference, value: boolean) {
  if (values[preference] === value) return;
  values[preference] = value;
  for (const listener of listeners) listener();
}

AccessibilityInfo.isReduceMotionEnabled()
  .then((value) => set('reduceMotion', value))
  .catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => set('reduceMotion', value));
watchScreenReader((value) => set('screenReader', value));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function usePreference(preference: Preference): boolean {
  return useSyncExternalStore(
    subscribe,
    () => values[preference],
    () => false,
  );
}

/** "Reduce motion" is on: animations show their end state at once. */
export function useReducedMotion(): boolean {
  return usePreference('reduceMotion');
}

/** A screen reader is on: content shows whole, so it is announced once. */
export function useScreenReader(): boolean {
  return usePreference('screenReader');
}
