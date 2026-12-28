import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { RoundButton } from './RoundButton';

/** The top of the four tabs (spec 037 AC10): the title, the tab's own buttons and "Perfil". */
export function TabHeader({
  title,
  overline,
  children,
}: {
  title: string;
  /** A line over the title (Today's date). */
  overline?: ReactNode;
  /** Round buttons before the profile's. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <View style={styles.header}>
      <View style={styles.text}>
        {overline}
        <AppText variant="title">{title}</AppText>
      </View>
      {children}
      <RoundButton
        icon="user"
        label={t.tabs.profile}
        onPress={() => router.push('/profile')}
        testID="open-profile-screen"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  text: { flex: 1 },
});
