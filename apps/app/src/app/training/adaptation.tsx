import type { Profile, TrainingAdaptation } from '@pt/contracts';
import { canApplyChange, changeFits, defaultChangeIds, programToDraft } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AdaptationChangeRow } from '@/components/AdaptationChangeRow';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PassageSources } from '@/components/PassageSources';
import { Screen } from '@/components/Screen';
import { UndoToast } from '@/components/UndoToast';
import { useAdaptation } from '@/hooks/useAdaptation';
import { useAdaptationText } from '@/hooks/useAdaptationText';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useToday } from '@/hooks/useToday';
import { useExerciseLookups } from '@/hooks/useTraining';
import {
  useAiJob,
  useDecideAdaptation,
  useExplainAdaptation,
  useMarkAiJobSeen,
  useMe,
  useProgram,
  useRefreshAdaptation,
  useUndoAdaptation,
} from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { newId } from '@/lib/id';
import { dismissTrainingAdaptation } from '@/lib/reviewPrefs';
import { setRoutineDraft } from '@/lib/routineDraft';

/** How long a decision can be undone here (AC13). */
const UNDO_MS = 10_000;

/**
 * The weekly training proposal (spec 031): core's changes with fixed wording at once, the AI's words when
 * its job ends (AC7), a tick per change, "Aplicar N cambios" or "Ahora no" (AC10) and "Deshacer" (AC13).
 */
export default function AdaptationRoute() {
  const { t } = useI18n();
  const me = useMe();
  const { offered, query, data } = useAdaptation(me.data?.profile);
  if (!me.data?.profile) return <BlockingState />;
  const a = t.adaptation;
  const adaptation = data?.adaptation ?? null;
  if (offered && adaptation && !data?.managedByProfessional) {
    return (
      <Proposal key={adaptation.weekStart} adaptation={adaptation} profile={me.data.profile} />
    );
  }
  return (
    <Screen testID="adaptation-screen">
      <BackLink fallback="/training" />
      <AppText variant="title" accessibilityRole="header">
        {a.title}
      </AppText>
      <OfflineBanner />
      {offered && query.isError && !data ? (
        <Notice tone="danger" title={a.loadError} message={errorMessage(query.error, t)}>
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void query.refetch()}
            testID="adaptation-retry"
          />
        </Notice>
      ) : offered && query.isPending ? (
        <AppText tone="muted" testID="adaptation-loading">
          {t.common.loading}
        </AppText>
      ) : (
        <AppText tone="muted" testID="adaptation-none">
          {data?.managedByProfessional ? a.managed : a.none}
        </AppText>
      )}
    </Screen>
  );
}

/** Starts the week's explanation once, follows its job and reads the proposal again when it ends. */
function useExplanation(adaptation: TrainingAdaptation): { waiting: boolean } {
  const { locale } = useI18n();
  const online = useOnline();
  const explain = useExplainAdaptation();
  const refresh = useRefreshAdaptation();
  const { mutate: markSeen } = useMarkAiJobSeen();
  const missing = adaptation.status === 'proposed' && adaptation.texts === null;
  const started = explain.data?.status === 'started' ? explain.data.job.id : null;
  const jobId = missing ? (adaptation.aiJobId ?? started) : null;
  const job = useAiJob(jobId);
  const asked = useRef(false);
  const { mutate } = explain;
  const { weekStart } = adaptation;

  useEffect(() => {
    if (asked.current || !missing || jobId || !online) return;
    asked.current = true;
    mutate({ weekStart, clientRequestId: newId(), locale });
  }, [missing, jobId, online, mutate, weekStart, locale]);

  const status = job.data?.id === jobId ? job.data?.status : undefined;
  const finished = status !== undefined && status !== 'running';
  useEffect(() => {
    if (!jobId || !finished) return;
    markSeen(jobId);
    void refresh();
  }, [jobId, finished, markSeen, refresh]);

  // A failed start or job is not told: the fixed words stay (AC9).
  return {
    waiting:
      missing && online && (explain.isPending || (jobId !== null && !finished && !job.isError)),
  };
}

function Proposal({ adaptation, profile }: { adaptation: TrainingAdaptation; profile: Profile }) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const today = useToday();
  const online = useOnline();
  const program = useProgram();
  const { catalog, stats, exercises, statsById } = useExerciseLookups();
  const text = useAdaptationText(profile.units);
  const { waiting } = useExplanation(adaptation);
  const decide = useDecideAdaptation();
  const undo = useUndoAdaptation();
  /** What the user ticked or unticked: the AI's words and picks never move it (AC7). */
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [undoOffered, setUndoOffered] = useState(false);
  const a = t.adaptation;
  const { changes, status, texts, weekStart } = adaptation;
  const proposed = status === 'proposed';

  useEffect(() => {
    if (!undoOffered) return;
    const timer = setTimeout(() => setUndoOffered(false), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undoOffered]);

  const routine = program.data ?? null;
  const facts = useMemo(
    () => ({ createdAt: adaptation.createdAt, profile, catalog: exercises, stats: statsById }),
    [adaptation.createdAt, profile, exercises, statsById],
  );
  // Without the routine and the logs a tick could be wrong: they are kept offline too.
  const ready = !program.isPending && !catalog.isPending && !stats.isPending;
  const defaults = routine ? defaultChangeIds(routine, changes, facts) : [];
  const ticked = changes
    .filter(
      (c) =>
        routine && canApplyChange(routine, c, facts) && (touched[c.id] ?? defaults.includes(c.id)),
    )
    .map((c) => c.id);
  const staleLine = (c: TrainingAdaptation['changes'][number]) =>
    !proposed || !ready || (routine && changeFits(routine, c, facts))
      ? null
      : routine && changeFits(routine, c)
        ? a.logChanged
        : a.routineChanged;

  /** The AI's reason, or core's. A lighter week always says what it takes away: that is what is accepted. */
  const reasonOf = (c: TrainingAdaptation['changes'][number]) => {
    const words = texts?.reasons.find((r) => r.changeId === c.id)?.text;
    if (!words) return text.why(c);
    return c.kind === 'deload' ? `${words} ${text.why(c)}` : words;
  };

  const decided = { onSuccess: () => setUndoOffered(true) };
  const pending = decide.isPending ? decide.variables.decision : null;
  const busy = pending !== null || undo.isPending;
  const error = decide.error ?? undo.error;
  const deload = changes.some((c) => c.kind === 'deload');
  const openRoutine = () => {
    if (routine) setRoutineDraft(programToDraft(routine));
    router.push(routine ? '/training/routine' : '/training');
  };
  const close = () => (router.canGoBack() ? router.back() : router.replace('/training'));
  const shown =
    status === 'accepted' ? changes.filter((c) => adaptation.appliedIds.includes(c.id)) : changes;

  return (
    <Screen
      testID="adaptation-screen"
      footer={
        proposed ? (
          <>
            {online ? null : (
              <AppText variant="caption" tone="muted" testID="adaptation-needs-connection">
                {a.needsConnection}
              </AppText>
            )}
            <Button
              label={
                deload
                  ? a.applyDeload
                  : ticked.length === 1
                    ? a.applyOne
                    : format(a.applyOther, { count: ticked.length })
              }
              onPress={() =>
                decide.mutate(
                  { weekStart, decision: 'accept', changeIds: ticked, today, locale },
                  decided,
                )
              }
              loading={pending === 'accept'}
              disabled={!online || !ready || busy || ticked.length === 0}
              testID="adaptation-apply"
            />
            <Button
              variant="ghost"
              label={a.notNow}
              onPress={() => decide.mutate({ weekStart, decision: 'reject', today }, decided)}
              loading={pending === 'reject'}
              disabled={!online || busy}
              testID="adaptation-reject"
            />
          </>
        ) : status === 'no_change' ? (
          <Button
            label={a.gotIt}
            onPress={() => {
              dismissTrainingAdaptation(weekStart);
              close();
            }}
            testID="adaptation-got-it"
          />
        ) : undoOffered ? (
          <UndoToast
            message={status === 'accepted' ? a.applied : a.rejected}
            onUndo={() => {
              setUndoOffered(false);
              undo.mutate(weekStart);
            }}
          />
        ) : undefined
      }
    >
      <BackLink fallback="/training" />
      <AppText variant="title" accessibilityRole="header">
        {a.title}
      </AppText>
      <OfflineBanner />
      {error ? (
        <Notice tone="danger" message={errorMessage(error, t)} testID="adaptation-error" />
      ) : null}
      {status === 'accepted' || status === 'rejected' ? (
        <Notice
          tone={status === 'accepted' ? 'success' : 'info'}
          message={status === 'accepted' ? a.applied : a.rejected}
          testID="adaptation-outcome"
        />
      ) : null}
      {proposed || status === 'no_change' ? (
        <AppText weight="bold" testID="adaptation-headline">
          {text.headline(adaptation)}
        </AppText>
      ) : null}
      {waiting ? (
        <View style={styles.waiting} testID="adaptation-waiting">
          <ActivityIndicator accessibilityLabel={a.waiting} />
          <AppText variant="caption" tone="muted">
            {a.waiting}
          </AppText>
        </View>
      ) : null}
      {texts?.summary ? (
        <Card title={a.summary} testID="adaptation-summary">
          <AppText>{texts.summary.text}</AppText>
          <PassageSources cited={texts.summary.cited} testID="adaptation-source" />
        </Card>
      ) : null}
      {shown.length > 0 ? (
        <Card title={status === 'accepted' ? a.changesApplied : a.changes}>
          {shown.map((c) => (
            <AdaptationChangeRow
              key={c.id}
              change={c}
              title={text.change(c)}
              reason={reasonOf(c)}
              checked={ticked.includes(c.id)}
              onChange={
                proposed
                  ? (checked) => setTouched((state) => ({ ...state, [c.id]: checked }))
                  : null
              }
              stale={staleLine(c)}
              onOpenRoutine={openRoutine}
            />
          ))}
        </Card>
      ) : null}
      {adaptation.reasons.map((r) => (
        <View key={r} style={styles.reason}>
          <AppText testID={`adaptation-reason-${r}`}>{text.reason(r, adaptation)}</AppText>
          {r === 'few_sessions' ? (
            <Button
              variant="ghost"
              label={`${a.weekLink} ›`}
              onPress={() => router.push('/settings/week')}
              testID="adaptation-week"
            />
          ) : null}
        </View>
      ))}
      <AppText variant="caption" tone="muted" testID="adaptation-approximate">
        {a.approximate}
      </AppText>
      <AppText variant="caption" tone="muted">
        {t.training.injuryNote}
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  waiting: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  reason: { gap: tokens.space.xs, alignItems: 'flex-start' },
});
