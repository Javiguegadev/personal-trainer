/**
 * What Today keeps on the device (spec 039), one copy per user: the suggestions hidden and on which day
 * (AC6), and the imported workouts whose effort was put off with "Ahora no" (AC17). Without storage they
 * simply show again.
 */
import type { SuggestionKind } from '@pt/core';
import { useSyncExternalStore } from 'react';
import { storage } from './storage';

export interface TodayPrefs {
  /** The local date each kind was hidden on. */
  hidden: Partial<Record<SuggestionKind, string>>;
  effortPutOff: string[];
}

const KEY_PREFIX = 'pt.today-prefs.v1.';
const EMPTY: TodayPrefs = { hidden: {}, effortPutOff: [] };
const KINDS: readonly SuggestionKind[] = ['session', 'readiness', 'load', 'training', 'food'];
/** The question is asked for 3 days only, so a few ids are enough. */
const MAX_PUT_OFF = 30;

let userId: string | null = null;
let prefs: TodayPrefs = EMPTY;
const listeners = new Set<() => void>();

function parse(text: string | null): TodayPrefs {
  if (!text) return EMPTY;
  try {
    const raw = JSON.parse(text) as { hidden?: Record<string, unknown>; effortPutOff?: unknown };
    const hidden: TodayPrefs['hidden'] = {};
    for (const kind of KINDS) {
      const date = raw.hidden?.[kind];
      if (typeof date === 'string') hidden[kind] = date;
    }
    const putOff = Array.isArray(raw.effortPutOff) ? raw.effortPutOff : [];
    return { hidden, effortPutOff: putOff.filter((id): id is string => typeof id === 'string') };
  } catch {
    return EMPTY;
  }
}

function update(next: TodayPrefs) {
  prefs = next;
  if (userId) storage.setItem(KEY_PREFIX + userId, JSON.stringify(prefs));
  emit();
}

function emit() {
  for (const listener of listeners) listener();
}

/** Loads the signed-in user's copy (or forgets it on sign-out). */
export function setTodayPrefsUser(next: string | null): void {
  if (next === userId) return;
  userId = next;
  prefs = next ? parse(storage.getItem(KEY_PREFIX + next)) : EMPTY;
  emit();
}

export const hideSuggestion = (kind: SuggestionKind, today: string): void =>
  update({ ...prefs, hidden: { ...prefs.hidden, [kind]: today } });

export const putOffEffort = (workoutId: string): void =>
  update({ ...prefs, effortPutOff: [...prefs.effortPutOff, workoutId].slice(-MAX_PUT_OFF) });

/** Deletes the copy of a user who signs out (spec 003 AC22). */
export function removeTodayPrefs(user: string): void {
  storage.removeItem(KEY_PREFIX + user);
  if (user === userId) {
    prefs = EMPTY;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => prefs;

export function useTodayPrefs(): TodayPrefs {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
