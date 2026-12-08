/**
 * What the assistant keeps on the device (spec 019 AC14), one copy per user: the thinking switch of a
 * listed account ("Razonar antes de responder"), on unless turned off. It only matters while the API
 * lists the account; for any other the API answers with thinking whatever is sent.
 */
import type { AssistantThinking } from '@pt/contracts';
import { useSyncExternalStore } from 'react';
import { storage } from './storage';

const KEY_PREFIX = 'pt.assistant-prefs.v1.';

let userId: string | null = null;
let thinking: AssistantThinking = 'adaptive';
const listeners = new Set<() => void>();

function read(user: string): AssistantThinking {
  try {
    const raw = JSON.parse(storage.getItem(KEY_PREFIX + user) ?? 'null') as {
      thinking?: unknown;
    } | null;
    return raw?.thinking === 'off' ? 'off' : 'adaptive';
  } catch {
    return 'adaptive';
  }
}

function emit() {
  for (const listener of listeners) listener();
}

/** Loads the signed-in user's copy (or forgets it on sign-out). */
export function setAssistantPrefsUser(next: string | null): void {
  if (next === userId) return;
  userId = next;
  thinking = next ? read(next) : 'adaptive';
  emit();
}

/** The switch "Razonar antes de responder". */
export function setAssistantThinking(next: AssistantThinking): void {
  thinking = next;
  try {
    if (userId) storage.setItem(KEY_PREFIX + userId, JSON.stringify({ thinking }));
  } catch {
    // Without storage the switch is on again after a restart.
  }
  emit();
}

/** Deletes the copy of a user who signs out (spec 003 AC22). */
export function removeAssistantPrefs(user: string): void {
  storage.removeItem(KEY_PREFIX + user);
  if (user === userId) {
    thinking = 'adaptive';
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => thinking;

export function useAssistantThinking(): AssistantThinking {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
