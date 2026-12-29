import { mealPlanJobCard } from '@pt/api-client';
import type { Profile } from '@pt/contracts';
import { mealPlanAvailability } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useAiJob, useMarkAiJobSeen, useUnseenAiJobs } from '@/lib/api';
import { forgetMealPlanJob, useFollowedMealPlanJob } from '@/lib/mealPlanJob';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/** The card of the AI menu, or null. Following the job here keeps it going while the card is folded. */
export function useMealPlanJobCard(profile: Profile, hasTargets: boolean) {
  const followed = useAiJob(useFollowedMealPlanJob());
  const unseen = useUnseenAiJobs();
  const card = mealPlanJobCard(unseen.data, followed.data);
  return mealPlanAvailability(profile.safetyFlags, hasTargets) === 'ok' ? card : null;
}

/**
 * The AI menu on Today (spec 025 part c, spec 028 AC4): "Preparando tu menú con IA" while the one
 * this device asked for runs (followed here, so leaving the wait loses nothing), then "Tu menú con IA
 * está listo" with "Ver el menú", or "No hemos podido…" with "Volver a intentarlo"; "Descartar" marks
 * it seen. Nothing when menus are not offered (AC14, AC15): the job's menu is never shown then (D14).
 */
export function TodayMealPlanJob({
  profile,
  hasTargets,
}: {
  profile: Profile;
  hasTargets: boolean;
}) {
  const { t, format } = useI18n();
  const router = useRouter();
  const { mutate: markSeen } = useMarkAiJobSeen();
  const card = useMealPlanJobCard(profile, hasTargets);
  if (!card) return null;

  const k = t.mealPlan.ai.today;
  const { job } = card;
  const openJob = () => router.push({ pathname: '/plan/menu', params: { job: job.id } });
  const dismiss = () => {
    markSeen(job.id);
    forgetMealPlanJob(job.id);
  };

  if (card.kind === 'running') {
    return (
      <Card title={k.runningTitle} testID="today-meal-plan-running">
        <AppText tone="muted" testID="today-meal-plan-step">
          {t.mealPlan.ai.waiting.steps[job.step ?? 'reading']}
        </AppText>
        <Button
          variant="secondary"
          label={k.view}
          accessibilityLabel={k.viewLabel}
          onPress={openJob}
          testID="today-meal-plan-view"
        />
      </Card>
    );
  }

  const ready = card.kind === 'ready';
  const days = ready ? card.result.request.days.length : 0;
  return (
    <Card
      title={ready ? k.readyTitle : k.failedTitle}
      testID={ready ? 'today-meal-plan-ready' : 'today-meal-plan-failed'}
    >
      <AppText>
        {ready
          ? days === 1
            ? k.readyOne
            : format(k.readyOther, { count: String(days) })
          : k.failed}
      </AppText>
      <View style={styles.actions}>
        <Button
          label={ready ? k.open : k.retry}
          onPress={() => {
            if (ready) return openJob();
            dismiss();
            router.push('/plan/menu');
          }}
          testID={ready ? 'today-meal-plan-open' : 'today-meal-plan-retry'}
        />
        <Button
          variant="ghost"
          label={k.dismiss}
          onPress={dismiss}
          testID="today-meal-plan-dismiss"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { gap: tokens.space.xs },
});
