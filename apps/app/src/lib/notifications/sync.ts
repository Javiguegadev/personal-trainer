/**
 * Keeps the phone's scheduled notices and its push registration as the settings say (spec 034 AC3, AC6,
 * AC9, AC17). One run at a time, and the last one asked for wins. It never throws: what could not be done
 * is tried again the next time.
 */
import type { PushDeviceDelete, PushDevicePut } from '@pt/contracts';
import { useSyncExternalStore } from 'react';
import { loadNotificationSource } from './source';
import { getNotificationState, getNotificationUser, updateNotificationState } from './state';
import type {
  ChannelNames,
  NotificationPermission,
  NotificationSource,
  ScheduledNotice,
} from './types';

const REFRESH_MS = 24 * 60 * 60 * 1000;
/** A sign-out does not wait longer than this for the API. */
const SIGN_OUT_MS = 3_000;

interface PushApi {
  savePushDevice(body: PushDevicePut): Promise<void>;
  deletePushDevice(body: PushDeviceDelete): Promise<void>;
}

/** Set by `lib/api.ts`: importing it here would close a circle through `signOut`. */
let api: PushApi | null = null;
export function setPushApi(next: PushApi): void {
  api = next;
}

export interface NotificationStatus {
  /** Null while it is being checked. */
  available: boolean | null;
  /** False where only the phone's own reminders work (Expo Go). */
  pushes: boolean;
  permission: NotificationPermission;
  /** The last registration failed with a connection: "Propuestas" would stay silent. */
  registrationFailed: boolean;
}

let status: NotificationStatus = {
  available: null,
  pushes: false,
  permission: 'undetermined',
  registrationFailed: false,
};
const listeners = new Set<() => void>();

function setStatus(change: Partial<NotificationStatus>) {
  status = { ...status, ...change };
  for (const listener of listeners) listener();
}

export interface NotificationSyncInput {
  user: string;
  notices: readonly ScheduledNotice[];
  /** Null with no pushed kind on. */
  device: Omit<PushDevicePut, 'token' | 'platform'> | null;
  channels: ChannelNames;
  online: boolean;
}

async function replaceScheduled(source: NotificationSource, notices: readonly ScheduledNotice[]) {
  const wanted = new Set(notices.map((n) => n.id));
  const current = await source.scheduledIds();
  await source.cancel(current.filter((id) => !wanted.has(id)));
  const kept = new Set(current);
  for (const notice of notices) if (!kept.has(notice.id)) await source.schedule(notice);
}

async function register(source: NotificationSource, input: NotificationSyncInput): Promise<void> {
  const { registration } = getNotificationState();
  const store = (next: typeof registration) => {
    if (getNotificationUser() === input.user) updateNotificationState({ registration: next });
  };
  if (!api || !input.online) return;
  if (!input.device) {
    if (registration) {
      await api.deletePushDevice({ token: registration.token });
      store(null);
    }
    return;
  }
  const key = JSON.stringify(input.device);
  const now = Date.now();
  if (registration?.key === key && Math.abs(now - registration.at) < REFRESH_MS) return;
  const token = await source.pushToken();
  if (getNotificationUser() !== input.user) return;
  if (registration && registration.token !== token) {
    // The phone got another token: the old one is dead, and Expo's receipt would say so anyway.
    await api.deletePushDevice({ token: registration.token }).catch(() => undefined);
  }
  await api.savePushDevice({ ...input.device, token, platform: source.platform });
  store({ token, key, at: now });
}

/** What the screen and the Today card need to know, before any list has loaded. */
export async function checkNotifications(): Promise<{
  source: NotificationSource | null;
  permission: NotificationPermission;
}> {
  const source = await loadNotificationSource();
  const permission = source ? await source.permission() : 'denied';
  setStatus({ available: source !== null, pushes: source?.pushes ?? false, permission });
  return { source, permission };
}

async function run(input: NotificationSyncInput): Promise<void> {
  const { source, permission } = await checkNotifications();
  if (!source) return;
  if (getNotificationUser() !== input.user) return;
  const granted = permission === 'granted';
  if (granted) await source.setChannels(input.channels);
  await replaceScheduled(source, granted ? input.notices : []);
  try {
    await register(source, {
      ...input,
      device: granted && source.pushes ? input.device : null,
    });
    if (input.online) setStatus({ registrationFailed: false });
  } catch {
    setStatus({ registrationFailed: input.device !== null });
  }
}

let running: Promise<void> | null = null;
let next: NotificationSyncInput | null = null;

export function syncNotifications(input: NotificationSyncInput): Promise<void> {
  next = input;
  running ??= (async () => {
    while (next) {
      const current: NotificationSyncInput = next;
      next = null;
      await run(current).catch(() => undefined);
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** "Notificaciones" turns a kind on: the phone asks, if it still can (AC2). */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  const source = await loadNotificationSource();
  if (!source) return 'denied';
  const permission = await source.request().catch((): NotificationPermission => 'denied');
  setStatus({ permission });
  return permission;
}

export async function openNotificationSettings(): Promise<void> {
  await (await loadNotificationSource())?.openSettings();
}

/**
 * Before the session ends (AC17): nothing stays scheduled, and the API forgets this phone. When it cannot
 * be reached the push token is dropped on the phone, so the next account never sees this one's notices.
 */
export async function stopNotifications(): Promise<void> {
  next = null;
  const source = await loadNotificationSource().catch(() => null);
  if (!source) return;
  const { registration } = getNotificationState();
  try {
    await source.cancel(await source.scheduledIds());
  } catch {
    // The next account's first sync cancels what is left.
  }
  if (!registration) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), SIGN_OUT_MS);
  });
  try {
    if (!api) throw new Error('no api');
    await Promise.race([api.deletePushDevice({ token: registration.token }), late]);
  } catch {
    await source.dropPushToken().catch(() => undefined);
  } finally {
    clearTimeout(timer);
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getStatus = () => status;

export function useNotificationStatus(): NotificationStatus {
  return useSyncExternalStore(subscribe, getStatus, getStatus);
}
