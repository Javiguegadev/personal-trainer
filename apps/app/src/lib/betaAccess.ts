/**
 * The closed beta's refusal of the signed-in account (spec 018 AC7, AC8): `not_invited` or
 * `invite_removed`, from any API call. Kept on the device, one copy per user, so the app opens on the
 * not-invited screen again without a connection and without asking the API by itself; it goes when
 * the person signs out ("Salir") or deletes the account.
 */
import type { BetaRefusal } from '@pt/api-client';
import { useSyncExternalStore } from 'react';
import { storage } from './storage';

const KEY_PREFIX = 'pt.beta-refusal.v1.';

let userId: string | null = null;
let refusal: BetaRefusal | null = null;
const listeners = new Set<() => void>();

function parse(text: string | null): BetaRefusal | null {
  return text === 'not_invited' || text === 'invite_removed' ? text : null;
}

function emit() {
  for (const listener of listeners) listener();
}

/** Loads the signed-in user's refusal (or forgets it on sign-out). */
export function setBetaAccessUser(next: string | null): void {
  if (next === userId) return;
  userId = next;
  refusal = next ? parse(storage.getItem(KEY_PREFIX + next)) : null;
  emit();
}

/** The API refused the account: the root guard sends the app to the not-invited screen. */
export function refuseBetaAccess(code: BetaRefusal): void {
  if (refusal === code) return;
  refusal = code;
  if (userId) storage.setItem(KEY_PREFIX + userId, code);
  emit();
}

/** Deletes the copy of a user who signs out. */
export function removeBetaAccess(user: string): void {
  storage.removeItem(KEY_PREFIX + user);
  if (user === userId) {
    refusal = null;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => refusal;

export function useBetaRefusal(): BetaRefusal | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
