/**
 * What the notices keep on the device (spec 034), one copy per account, never sent to the API: the
 * settings of "Notificaciones", whether the Today card was already offered (AC4), the last review opened
 * (AC5) and the registration of this phone for the pushes (AC9). Deleted on sign-out.
 */
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  IsoDateSchema,
  NOTIFICATION_RULES,
  NotificationSettingsSchema,
  type NotificationKind,
  type NotificationSettings,
} from '@pt/contracts';
import { useSyncExternalStore } from 'react';
import { storage } from '../storage';

/** What the API knows of this phone: the token and, to see a change, everything else that was sent. */
export interface PushRegistration {
  token: string;
  key: string;
  /** Epoch milliseconds: it is refreshed once a day, so the API does not take it for abandoned. */
  at: number;
}

export interface NotificationState {
  settings: NotificationSettings;
  /** A kind was turned on at some time: the card has done its job. */
  everOn: boolean;
  cardDismissed: boolean;
  /** Different days with the app open, until there are enough for the card. */
  openedDays: string[];
  openedReviewWeek: string | null;
  registration: PushRegistration | null;
}

const KEY_PREFIX = 'pt.notifications.v1.';
const EMPTY: NotificationState = {
  settings: DEFAULT_NOTIFICATION_SETTINGS,
  everOn: false,
  cardDismissed: false,
  openedDays: [],
  openedReviewWeek: null,
  registration: null,
};

let userId: string | null = null;
let state: NotificationState = EMPTY;
const listeners = new Set<() => void>();

function parseRegistration(value: unknown): PushRegistration | null {
  if (!value || typeof value !== 'object') return null;
  const { token, key, at } = value as Partial<Record<keyof PushRegistration, unknown>>;
  return typeof token === 'string' && typeof key === 'string' && typeof at === 'number'
    ? { token, key, at }
    : null;
}

/** Field by field: a copy written by another version of the app keeps what is still valid. */
function parse(text: string | null): NotificationState {
  if (!text) return EMPTY;
  try {
    const raw = JSON.parse(text) as Partial<Record<keyof NotificationState, unknown>>;
    const settings = NotificationSettingsSchema.safeParse(raw.settings);
    const isDay = (value: unknown): value is string => IsoDateSchema.safeParse(value).success;
    return {
      settings: settings.success ? settings.data : EMPTY.settings,
      everOn: raw.everOn === true,
      cardDismissed: raw.cardDismissed === true,
      openedDays: Array.isArray(raw.openedDays) ? raw.openedDays.filter(isDay) : [],
      openedReviewWeek: isDay(raw.openedReviewWeek) ? raw.openedReviewWeek : null,
      registration: parseRegistration(raw.registration),
    };
  } catch {
    return EMPTY;
  }
}

function emit() {
  for (const listener of listeners) listener();
}

/** Loads the signed-in user's copy (or forgets it on sign-out). */
export function setNotificationUser(next: string | null): void {
  if (next === userId) return;
  userId = next;
  state = next ? parse(storage.getItem(KEY_PREFIX + next)) : EMPTY;
  emit();
}

export const getNotificationUser = (): string | null => userId;
export const getNotificationState = (): NotificationState => state;

export function updateNotificationState(change: Partial<NotificationState>): void {
  state = { ...state, ...change };
  if (userId) storage.setItem(KEY_PREFIX + userId, JSON.stringify(state));
  emit();
}

export function updateNotificationSettings(change: Partial<NotificationSettings>): void {
  updateNotificationState({ settings: { ...state.settings, ...change } });
}

/** Turning a kind on needs the permission first (AC2). */
export function setNotificationKinds(kinds: readonly NotificationKind[], on: boolean): void {
  updateNotificationState({
    settings: {
      ...state.settings,
      kinds: { ...state.settings.kinds, ...Object.fromEntries(kinds.map((kind) => [kind, on])) },
    },
    everOn: state.everOn || on,
  });
}

/** The app is open on this day (AC4). */
export function recordOpenedDay(day: string): void {
  if (state.openedDays.includes(day)) return;
  if (state.openedDays.length >= NOTIFICATION_RULES.offerAfterDays) return;
  updateNotificationState({ openedDays: [...state.openedDays, day] });
}

/** The review of the week starting on `weekStart` was opened: no reminder for it (AC5). */
export function recordOpenedReview(weekStart: string): void {
  if (state.openedReviewWeek === null || state.openedReviewWeek < weekStart) {
    updateNotificationState({ openedReviewWeek: weekStart });
  }
}

/** Deletes the copy of a user who signs out (spec 003 AC22). */
export function removeNotificationState(user: string): void {
  storage.removeItem(KEY_PREFIX + user);
  if (user === userId) {
    state = EMPTY;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNotificationState(): NotificationState {
  return useSyncExternalStore(subscribe, getNotificationState, getNotificationState);
}
