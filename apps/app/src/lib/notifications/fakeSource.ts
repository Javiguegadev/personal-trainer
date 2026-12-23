import type { NotificationPermission, NotificationSource, ScheduledNotice } from './types';

/**
 * A scripted phone for the web mock build (spec 034), as the fake health store of spec 027: the E2E
 * journeys set `__ptNotificationsFake` before the app starts (Playwright `addInitScript`) and drive
 * `__ptNotifications` from the test.
 */
export interface NotificationsFakeConfig {
  /** Default `undetermined`. */
  permission?: NotificationPermission;
  /** What the user answers when asked (default true). */
  allows?: boolean;
  /** A notice whose tap started the app (its `data`). */
  openedWith?: unknown;
}

export interface NotificationsFakeControl {
  /** Times the system's question was shown. */
  requests: number;
  scheduled: ScheduledNotice[];
  settingsOpened: number;
  tokenDropped: boolean;
  /** The user changes the permission in the phone's settings. */
  setPermission: (permission: NotificationPermission) => void;
  /** The user taps a notice with this `data`. */
  open: (data: unknown) => void;
  /** A notice arrives with the app on screen: whether its banner shows. */
  receive: (data: unknown) => boolean;
}

interface FakeGlobals {
  __ptNotificationsFake?: NotificationsFakeConfig;
  __ptNotifications?: NotificationsFakeControl;
}

const globals = globalThis as FakeGlobals;

/** The fake when a test asked for it, otherwise null. */
export function fakeNotificationSource(): NotificationSource | null {
  const config = globals.__ptNotificationsFake;
  if (!config) return null;
  let permission = config.permission ?? 'undetermined';
  let opened: (data: unknown) => void = () => undefined;
  let shows: (data: unknown) => boolean = () => true;

  const control: NotificationsFakeControl = {
    requests: 0,
    scheduled: [],
    settingsOpened: 0,
    tokenDropped: false,
    setPermission: (next) => {
      permission = next;
    },
    open: (data) => opened(data),
    receive: (data) => shows(data),
  };
  globals.__ptNotifications = control;

  return {
    platform: 'ios',
    pushes: true,
    permission: () => Promise.resolve(permission),
    request: () => {
      control.requests += 1;
      // As the phone: once refused, it is not asked again.
      if (permission === 'undetermined')
        permission = config.allows === false ? 'denied' : 'granted';
      return Promise.resolve(permission);
    },
    setChannels: () => Promise.resolve(),
    scheduledIds: () => Promise.resolve(control.scheduled.map((n) => n.id)),
    schedule: (notice) => {
      control.scheduled = [...control.scheduled.filter((n) => n.id !== notice.id), notice].sort(
        (a, b) => a.at - b.at,
      );
      return Promise.resolve();
    },
    cancel: (ids) => {
      control.scheduled = control.scheduled.filter((n) => !ids.includes(n.id));
      return Promise.resolve();
    },
    pushToken: () => Promise.resolve('ExponentPushToken[e2e-phone]'),
    dropPushToken: () => {
      control.tokenDropped = true;
      return Promise.resolve();
    },
    onOpened: (listener) => {
      opened = listener;
      if (config.openedWith !== undefined) listener(config.openedWith);
    },
    onForeground: (next) => {
      shows = next;
    },
    openSettings: () => {
      control.settingsOpened += 1;
      return Promise.resolve();
    },
  };
}
