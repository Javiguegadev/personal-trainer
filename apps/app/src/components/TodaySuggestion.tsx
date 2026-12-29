import type { Profile } from '@pt/contracts';
import { isStaleSession, nextTrainingToday, todaySuggestion, type SuggestionKind } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTodayPlan, useTodayReadiness } from '@/hooks/useCheckin';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { usePlannedStart } from '@/hooks/usePlannedStart';
import { usePlanText } from '@/hooks/usePlanText';
import { useReadinessText } from '@/hooks/useReadinessText';
import { useTheme } from '@/hooks/useTheme';
import { useTrainingActions } from '@/hooks/useTraining';
import { useTrainingLoad } from '@/hooks/useTrainingLoad';
import { useWeekText } from '@/hooks/useWeekText';
import { useFoodLog, usePlan, useProgram } from '@/lib/api';
import { useSession } from '@/lib/liveSession';
import { hideSuggestion, useTodayPrefs } from '@/lib/todayPrefs';
import { profileActivities } from '@/lib/week';
import { AppText } from './AppText';
import { Button } from './Button';

/** Known: loaded, or nothing to wait for (offline without a copy, or an error). */
const settled = (query: { data: unknown; fetchStatus: string }) =>
  query.data !== undefined || query.fetchStatus !== 'fetching';

/**
 * The one line on top of Today (spec 039 AC5, AC6), chosen by `core` from what the device knows, with the
 * action that does it. "Ocultar" hides its kind until tomorrow.
 */
export function TodaySuggestion({ profile }: { profile: Profile }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const now = useNow(60_000);
  const { load, today, query: log } = useTrainingLoad(profile);
  const { readiness, settled: checkinSettled } = useTodayReadiness();
  const plan = usePlan(today);
  const program = useProgram();
  const food = useFoodLog(today);
  const live = useSession('live');
  const prefs = useTodayPrefs();
  const readinessPlan = useTodayPlan(profile);
  const actions = useTrainingActions();
  const startPlanned = usePlannedStart();
  const readinessText = useReadinessText();
  const planText = usePlanText();
  const weekText = useWeekText();
  const s = t.today.suggestion;

  // The card of the training block asks whether a session of hours ago finished (spec 009 AC13).
  if (live && isStaleSession(live, now.toISOString())) return null;
  // Nothing rather than a line that changes a moment later.
  if (!live && ![log, plan, program].every(settled)) return null;
  if (!live && !checkinSettled) return null;

  const next = nextTrainingToday({
    today,
    activities: profileActivities(profile),
    program: program.data ?? null,
    workouts: log.data ?? [],
    planned: plan.data?.workouts ?? [],
  });
  const suggestion = todaySuggestion({
    live: live !== null,
    readiness,
    plan: readinessPlan,
    trainingPending: next !== null,
    loadState: load?.state ?? null,
    foodLogged: food.data ? food.data.some((item) => item.localDate === today) : null,
    minuteOfDay: now.getHours() * 60 + now.getMinutes(),
    flags: profile.safetyFlags,
    hidden: (Object.keys(prefs.hidden) as SuggestionKind[]).filter(
      (kind) => prefs.hidden[kind] === today,
    ),
  });
  if (!suggestion) return null;

  const openSession = () =>
    router.push({ pathname: '/training/session', params: { slot: 'live' } });
  const training = (): { name: string; label: string; onPress: () => void } => {
    if (next?.type === 'planned') {
      return {
        name: planText.name(next.planned),
        label: next.planned.kind === 'gym' ? s.start : s.log,
        onPress: () => startPlanned.start(next.planned),
      };
    }
    if (next?.type === 'routine') {
      return {
        name: next.session.name,
        label: s.start,
        onPress: () => {
          actions.startProgram(next.session);
          openSession();
        },
      };
    }
    const slot = next?.slot;
    return {
      name: slot ? weekText.activityNoun(slot.kind, slot.label) : '',
      ...(slot && slot.kind !== 'strength'
        ? { label: s.log, onPress: () => router.push('/training/activity') }
        : { label: s.openTraining, onPress: () => router.navigate('/training') }),
    };
  };

  let text: string;
  let action: { label: string; onPress: () => void };
  switch (suggestion.kind) {
    case 'session':
      text = s.session;
      action = { label: t.training.continue, onPress: openSession };
      break;
    case 'food':
      text = s.food;
      action = { label: s.addFood, onPress: () => router.push('/food/add') };
      break;
    default: {
      const start = training();
      action = start;
      text =
        suggestion.kind === 'readiness'
          ? readinessText.line(suggestion.line)
          : suggestion.kind === 'load'
            ? s.load
            : format(s.training, { name: start.name });
    }
  }

  return (
    <View
      style={[styles.card, { backgroundColor: colors.primarySurface }]}
      testID="today-suggestion"
    >
      <AppText weight="semibold" testID={`suggestion-${suggestion.kind}`}>
        {text}
      </AppText>
      <View style={styles.actions}>
        <Button label={action.label} onPress={action.onPress} testID="suggestion-action" />
        <Button
          variant="ghost"
          label={s.hide}
          accessibilityLabel={s.hideA11y}
          onPress={() => hideSuggestion(suggestion.kind, today)}
          testID="suggestion-hide"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: tokens.radius.lg, padding: tokens.space.md, gap: tokens.space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
