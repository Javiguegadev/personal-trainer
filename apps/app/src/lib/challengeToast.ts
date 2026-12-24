import type { ChallengesResponse } from '@pt/contracts';
import { useSyncExternalStore } from 'react';

type Unseen = ChallengesResponse['unseen'];

/** How long a completed challenge or a new achievement stays (spec 036 AC7, AC10). */
export const CHALLENGE_TOAST_MS = 8000;

// Outside React, as the record toast: whatever tab is on top shows it.
let current: Unseen | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Unseen | null): void {
  if (timer) clearTimeout(timer);
  timer = next ? setTimeout(() => set(null), CHALLENGE_TOAST_MS) : null;
  current = next;
  listeners.forEach((listener) => listener());
}

export const offerChallengeToast = (unseen: Unseen): void => set(unseen);
export const clearChallengeToast = (): void => set(null);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): Unseen | null => current;

export function useChallengeToast(): Unseen | null {
  return useSyncExternalStore(subscribe, read, read);
}
