import type { NotificationTarget, NOTIFICATION_CHANNELS, PushPlatform } from '@pt/contracts';

/**
 * The phone's notifications as the app uses them (spec 034). One source per platform: `source.ts` for
 * iOS and Android, `source.web.ts`; which reminders there are is decided by `@pt/core`.
 */
export type NotificationPermission = 'undetermined' | 'granted' | 'denied';

/** A reminder ready to schedule: the same id always means the same moment, text and target. */
export interface ScheduledNotice {
  id: string;
  title: string;
  body: string;
  /** Epoch milliseconds. */
  at: number;
  target: NotificationTarget;
}

/** The names of Android's channels, in the user's language. */
export type ChannelNames = Record<keyof typeof NOTIFICATION_CHANNELS, string>;

export interface NotificationSource {
  platform: PushPlatform;
  /** False in Expo Go, which has no push: only the reminders of the phone. */
  pushes: boolean;
  permission(): Promise<NotificationPermission>;
  /** Shows the system's question when it still can (AC2). */
  request(): Promise<NotificationPermission>;
  /** Android's channels, before anything is scheduled or pushed. */
  setChannels(names: ChannelNames): Promise<void>;
  scheduledIds(): Promise<string[]>;
  schedule(notice: ScheduledNotice): Promise<void>;
  cancel(ids: readonly string[]): Promise<void>;
  /** This phone's Expo push token. It asks Expo's service, so it fails offline. */
  pushToken(): Promise<string>;
  /** Makes the push token useless, for a sign-out that could not reach the API (AC17). */
  dropPushToken(): Promise<void>;
  /** A tapped notice, the one that started the app included, each one once (AC14). */
  onOpened(listener: (data: unknown) => void): void;
  /** Whether a notice that arrives with the app on screen shows as a silent banner (AC15). */
  onForeground(shows: (data: unknown) => boolean): void;
  openSettings(): Promise<void>;
}
