import { NOTIFICATION_CHANNELS } from '@pt/contracts';
import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import type * as NotificationsModule from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import type { NotificationPermission, NotificationSource } from './types';

/**
 * iOS and Android through `expo-notifications` (spec 034). The package looks its native modules up when it
 * is imported, which throws in a build made before it: it is imported only once they are known to be there.
 * Expo Go on Android is left out (AC18).
 */
type Notifications = typeof NotificationsModule;

let loading: Promise<Notifications | null> | null = null;

function loadModule(): Promise<Notifications | null> {
  loading ??=
    (isRunningInExpoGo() && Platform.OS === 'android') ||
    !requireOptionalNativeModule('ExpoNotificationScheduler')
      ? Promise.resolve(null)
      : import('expo-notifications').catch(() => null);
  return loading;
}

function permissionOf(
  n: Notifications,
  result: NotificationsModule.NotificationPermissionsStatus,
): NotificationPermission {
  // iOS may deliver quietly without having asked (`PROVISIONAL`): that is allowed too.
  if (result.granted || result.ios?.status === n.IosAuthorizationStatus.PROVISIONAL) {
    return 'granted';
  }
  return result.status === 'undetermined' ? 'undetermined' : 'denied';
}

function createSource(n: Notifications): NotificationSource {
  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    pushes: !isRunningInExpoGo(),

    permission: async () => permissionOf(n, await n.getPermissionsAsync()),

    request: async () =>
      permissionOf(
        n,
        await n.requestPermissionsAsync({
          // No badge number on the icon, ever (AC15).
          ios: { allowAlert: true, allowSound: true, allowBadge: false },
        }),
      ),

    async setChannels(names) {
      if (Platform.OS !== 'android') return;
      const { DEFAULT, LOW } = n.AndroidImportance;
      for (const key of ['reminders', 'notices', 'quiet'] as const) {
        await n.setNotificationChannelAsync(NOTIFICATION_CHANNELS[key], {
          name: names[key],
          // LOW neither sounds nor vibrates: the pushes of the quiet hours.
          importance: key === 'quiet' ? LOW : DEFAULT,
          showBadge: false,
        });
      }
    },

    scheduledIds: async () =>
      (await n.getAllScheduledNotificationsAsync()).map((request) => request.identifier),

    async schedule({ id, title, body, at, target }) {
      await n.scheduleNotificationAsync({
        identifier: id,
        content: { title, body, data: { target }, sound: 'default' },
        trigger: {
          type: n.SchedulableTriggerInputTypes.DATE,
          date: at,
          channelId: NOTIFICATION_CHANNELS.reminders,
        },
      });
    },

    async cancel(ids) {
      for (const id of ids) await n.cancelScheduledNotificationAsync(id);
    },

    async pushToken() {
      const projectId: unknown = Constants.expoConfig?.extra?.eas?.projectId;
      const token = await n.getExpoPushTokenAsync(
        typeof projectId === 'string' ? { projectId } : {},
      );
      return token.data;
    },

    dropPushToken: () => n.unregisterForNotificationsAsync(),

    onOpened(listener) {
      const open = (response: NotificationsModule.NotificationResponse) => {
        listener(response.notification.request.content.data);
        n.clearLastNotificationResponse();
      };
      n.addNotificationResponseReceivedListener(open);
      const last = n.getLastNotificationResponse();
      if (last) open(last);
    },

    onForeground(shows) {
      n.setNotificationHandler({
        handleNotification: (notification) => {
          const show = shows(notification.request.content.data);
          return Promise.resolve({
            shouldShowBanner: show,
            shouldShowList: show,
            shouldPlaySound: false,
            shouldSetBadge: false,
          });
        },
      });
    },

    openSettings: () => Linking.openSettings(),
  };
}

let source: Promise<NotificationSource | null> | null = null;

/** The phone's notifications, or null where the app cannot use them (AC18). */
export function loadNotificationSource(): Promise<NotificationSource | null> {
  source ??= loadModule().then((n) => (n ? createSource(n) : null));
  return source;
}
