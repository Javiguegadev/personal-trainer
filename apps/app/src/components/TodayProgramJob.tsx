import { workoutProgramJobCard } from '@pt/api-client';
import type { Profile } from '@pt/contracts';
import { workoutProgramAiOffered } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useAiJob, useMarkAiJobSeen, useUnseenAiJobs } from '@/lib/api';
import { forgetProgramJob, useFollowedProgramJob } from '@/lib/programJob';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/** The card of the AI program, or null. Following the job here keeps it going while the card is folded. */
export function useProgramJobCard(profile: Profile) {
  const followed = useAiJob(useFollowedProgramJob());
  const unseen = useUnseenAiJobs();
  const card = workoutProgramJobCard(unseen.data, followed.data);
  return workoutProgramAiOffered(profile.safetyFlags) ? card : null;
}

/**
 * The AI program on Today (spec 030 AC8, spec 028 AC4): "Preparando tu programa con IA" while the one
 * this device asked for runs (followed here, so leaving the wait loses nothing), then "Tu programa con
 * IA está listo" with "Ver el programa", or "No hemos podido…" with "Volver a intentarlo"; "Descartar"
 * marks it seen. Nothing when programs are not offered (AC4): the job's program is never shown then.
 */
export function TodayProgramJob({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  const router = useRouter();
  const { mutate: markSeen } = useMarkAiJobSeen();
  const card = useProgramJobCard(profile);
  if (!card) return null;

  const k = t.programAi.today;
  const { job } = card;
  const openJob = () => router.push({ pathname: '/training/program-ai', params: { job: job.id } });
  const dismiss = () => {
    markSeen(job.id);
    forgetProgramJob(job.id);
  };

  if (card.kind === 'running') {
    return (
      <Card title={k.runningTitle} testID="today-program-running">
        <AppText tone="muted" testID="today-program-step">
          {t.programAi.waiting.steps[job.step ?? 'reading']}
        </AppText>
        <Button
          variant="secondary"
          label={k.view}
          accessibilityLabel={k.viewLabel}
          onPress={openJob}
          testID="today-program-view"
        />
      </Card>
    );
  }

  const ready = card.kind === 'ready';
  return (
    <Card
      title={ready ? k.readyTitle : k.failedTitle}
      testID={ready ? 'today-program-ready' : 'today-program-failed'}
    >
      <AppText>{ready ? k.ready : k.failed}</AppText>
      <View style={styles.actions}>
        <Button
          label={ready ? k.open : k.retry}
          onPress={() => {
            if (ready) return openJob();
            dismiss();
            router.push('/training/program-ai');
          }}
          testID={ready ? 'today-program-open' : 'today-program-retry'}
        />
        <Button
          variant="ghost"
          label={k.dismiss}
          onPress={dismiss}
          testID="today-program-dismiss"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { gap: tokens.space.xs },
});
