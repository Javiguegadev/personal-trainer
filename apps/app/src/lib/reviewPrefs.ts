/**
 * What the weekly review keeps on the device (spec 014 AC1), one copy per user: the week whose review
 * without a proposal was closed with "Entendido". It never reaches the API (nothing is decided on such
 * a review). Without storage the card shows again after a restart. The weekly training proposal keeps the
 * week whose card was closed in the same way (spec 031 AC1, AC3).
 */
import { useSyncExternalStore } from 'react';
import { storage } from './storage';

const KEY_PREFIX = 'pt.review-prefs.v1.';

let userId: string | null = null;
interface Prefs {
  dismissedWeek: string | null;
  dismissedTrainingWeek: string | null;
}

const NONE: Prefs = { dismissedWeek: null, dismissedTrainingWeek: null };
let prefs = NONE;
const listeners = new Set<() => void>();

const week = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;

function read(user: string): Prefs {
  try {
    const raw = JSON.parse(storage.getItem(KEY_PREFIX + user) ?? 'null') as Partial<
      Record<keyof Prefs, unknown>
    > | null;
    return {
      dismissedWeek: week(raw?.dismissedWeek),
      dismissedTrainingWeek: week(raw?.dismissedTrainingWeek),
    };
  } catch {
    return NONE;
  }
}

function emit() {
  for (const listener of listeners) listener();
}

/** Loads the signed-in user's copy (or forgets it on sign-out). */
export function setReviewPrefsUser(next: string | null): void {
  if (next === userId) return;
  userId = next;
  prefs = next ? read(next) : NONE;
  emit();
}

function save(change: Partial<Prefs>): void {
  prefs = { ...prefs, ...change };
  if (userId) storage.setItem(KEY_PREFIX + userId, JSON.stringify(prefs));
  emit();
}

/** "Entendido" on the review of the week starting on `weekStart`. */
export function dismissReview(weekStart: string): void {
  save({ dismissedWeek: weekStart });
}

/** "Entendido" or "Cerrar" on the training proposal of the week starting on `weekStart`. */
export function dismissTrainingAdaptation(weekStart: string): void {
  save({ dismissedTrainingWeek: weekStart });
}

/** Deletes the copy of a user who signs out (spec 003 AC22). */
export function removeReviewPrefs(user: string): void {
  storage.removeItem(KEY_PREFIX + user);
  if (user === userId) {
    prefs = NONE;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => prefs;

export function useDismissedReviewWeek(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot).dismissedWeek;
}

export function useDismissedAdaptationWeek(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot).dismissedTrainingWeek;
}
