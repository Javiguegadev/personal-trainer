/**
 * Taps on a notice, and notices that arrive with the app on screen (spec 034 AC14, AC15). A tap may start
 * the app before anybody is signed in, so its target waits here until the app is ready to open it.
 */
import type { NotificationTarget } from '@pt/contracts';
import { useSyncExternalStore } from 'react';
import { showsInForeground, targetOf } from './notices';
import { loadNotificationSource } from './source';

let pending: NotificationTarget | null = null;
let path = '/';
let started = false;
const listeners = new Set<() => void>();

function setPending(next: NotificationTarget | null) {
  pending = next;
  for (const listener of listeners) listener();
}

/** Listens for the life of the app; a second call does nothing. */
export function startNotificationEvents(): void {
  if (started) return;
  started = true;
  void loadNotificationSource().then((source) => {
    source?.onForeground((data) => showsInForeground(data, path));
    source?.onOpened((data) => {
      const target = targetOf(data);
      if (target) setPending(target);
    });
  });
}

/** The screen on top. */
export function setCurrentPath(next: string): void {
  path = next;
}

/** Each tap opens its screen once. */
export function clearPendingTarget(): void {
  setPending(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getPending = () => pending;

export function usePendingTarget(): NotificationTarget | null {
  return useSyncExternalStore(subscribe, getPending, getPending);
}
