import type { Profile } from '@pt/contracts';
import { invitesWeighIn } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Icon, type IconName } from '@/components/Icon';
import { RoundButton } from '@/components/RoundButton';
import { focusAddButton } from '@/components/TabBar';
import { useEscape } from '@/hooks/useEscape';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useTrainingActions } from '@/hooks/useTraining';
import { useMe } from '@/lib/api';
import { focusView, type ViewRef } from '@/lib/focus';
import { useSession } from '@/lib/liveSession';

/**
 * "+" (spec 037 AC12–AC15): what can be added, the photo of the meal first. Each choice takes the sheet's
 * place, so closing it returns to the tab under it. "Peso" is only for who the app invites to weigh in.
 */
export default function AddRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <AddSheet profile={me.data.profile} />;
}

function AddSheet({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  const { colors, scheme } = useTheme();
  const area = tokens.area[scheme];
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const today = useToday();
  const live = useSession('live');
  const actions = useTrainingActions();
  const title = useRef<ViewRef>(null);
  const a = t.add;

  useEffect(() => focusView(title), []);
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
    // Once the sheet is gone: the tabs under it cannot take the focus before.
    setTimeout(focusAddButton, 350);
  }, [router]);
  useEscape(close);

  const open = (href: Href) => router.replace(href);
  const items: { key: string; label: string; icon: IconName; color: ColorValue; go: () => void }[] =
    [
      {
        key: 'food',
        label: a.food,
        icon: 'search',
        color: area.food,
        go: () => open('/food/add'),
      },
      {
        key: 'workout',
        label: live ? a.continueWorkout : a.workout,
        icon: 'play',
        color: area.training,
        go: () => {
          if (!live) actions.startLive();
          open({ pathname: '/training/session', params: { slot: 'live' } });
        },
      },
      {
        key: 'activity',
        label: a.activity,
        icon: 'activity',
        color: area.training,
        go: () => open('/training/activity'),
      },
      {
        key: 'water',
        label: a.water,
        icon: 'water',
        color: area.water,
        go: () => open({ pathname: '/water/[date]', params: { date: today } }),
      },
      ...(invitesWeighIn(profile.safetyFlags)
        ? [
            {
              key: 'weight',
              label: a.weight,
              icon: 'weight' as const,
              color: colors.text,
              go: () => open('/weight'),
            },
          ]
        : []),
      {
        key: 'voice',
        label: a.voice,
        icon: 'microphone',
        color: area.recovery,
        go: () => open('/voice'),
      },
    ];

  return (
    <View style={styles.screen} accessibilityViewIsModal testID="add-sheet">
      <Pressable
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        onPress={close}
        accessible={false}
        tabIndex={-1}
        testID="add-backdrop"
      />
      <View
        role="dialog"
        aria-label={a.title}
        style={[
          styles.sheet,
          { backgroundColor: colors.surface, paddingBottom: insets.bottom + tokens.space.lg },
        ]}
      >
        <View style={styles.header}>
          <View ref={title} accessible role="heading" tabIndex={-1} style={styles.title}>
            <AppText variant="title" accessibilityRole="none">
              {a.title}
            </AppText>
          </View>
          <RoundButton icon="close" label={a.close} onPress={close} testID="add-close" />
        </View>
        <ScrollView contentContainerStyle={styles.items} style={styles.scroll}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={a.photo}
            onPress={() => open({ pathname: '/food/add', params: { photo: '1' } })}
            testID="add-photo"
            style={({ pressed }) => [
              styles.photo,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Icon name="camera" color={colors.onPrimary} size={30} />
            <AppText
              variant="subtitle"
              weight="bold"
              style={[styles.grow, { color: colors.onPrimary }]}
            >
              {a.photo}
            </AppText>
          </Pressable>
          {items.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={item.go}
              testID={`add-${item.key}`}
              style={({ pressed }) => [
                styles.item,
                { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Icon name={item.icon} color={item.color} size={26} />
              <AppText weight="semibold">{item.label}</AppText>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  sheet: {
    width: '100%',
    maxWidth: tokens.layout.maxContentWidth,
    maxHeight: '90%',
    borderTopLeftRadius: tokens.radius.lg,
    borderTopRightRadius: tokens.radius.lg,
    paddingTop: tokens.space.lg,
    paddingHorizontal: tokens.space.md,
    gap: tokens.space.md,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  title: { flex: 1, outlineWidth: 0 },
  scroll: { flexGrow: 0 },
  items: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  grow: { flex: 1 },
  photo: {
    width: '100%',
    minHeight: 84,
    borderRadius: tokens.radius.lg,
    paddingHorizontal: tokens.space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
  },
  item: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 96,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    justifyContent: 'space-between',
    gap: tokens.space.sm,
  },
});
