import type { Profile } from '@pt/contracts';
import { offersNotifications } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useProLinks } from '@/lib/api';
import { updateNotificationState, useNotificationState } from '@/lib/notifications/state';
import { useNotificationStatus } from '@/lib/notifications/sync';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/** Whether Today offers the notices (spec 034 AC4). */
export function useNotificationsOffer(profile: Profile): boolean {
  const { available } = useNotificationStatus();
  const state = useNotificationState();
  const links = useProLinks();
  const offered = offersNotifications({
    openedDays: state.openedDays.length,
    newLink: links.data?.links.some((link) => link.status === 'active') ?? false,
    everOn: state.everOn,
    dismissed: state.cardDismissed,
    flags: profile.safetyFlags,
  });
  return available === true && offered;
}

/**
 * "¿Quieres que te avise?" (spec 034 AC4): once, after three days with the app open or with a linked
 * professional, only where notices work. Both buttons end it for good; nothing asks for the permission.
 */
export function NotificationsTodayCard({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  const router = useRouter();
  const offered = useNotificationsOffer(profile);
  if (!offered) return null;

  const c = t.notifications.card;
  const dismiss = () => updateNotificationState({ cardDismissed: true });
  return (
    <Card title={c.title} testID="notifications-card">
      <AppText>{profile.safetyFlags.includes('ed_soft_stop') ? c.textProposal : c.text}</AppText>
      <View style={styles.actions}>
        <Button
          variant="primary"
          label={c.choose}
          onPress={() => {
            dismiss();
            router.push('/settings/notifications');
          }}
          testID="notifications-card-choose"
        />
        <Button
          variant="ghost"
          label={c.later}
          onPress={dismiss}
          testID="notifications-card-later"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
