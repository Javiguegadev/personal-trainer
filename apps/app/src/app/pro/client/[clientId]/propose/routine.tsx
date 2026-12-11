import {
  MUSCLE_FILTERS,
  PRO_LIMITS,
  type Exercise,
  type MuscleFilter,
  type Program,
  type ProClientTraining,
} from '@pt/contracts';
import { isApiError, isProAccessRefused } from '@pt/api-client';
import {
  addDays,
  canSaveProgram,
  clientRecentExerciseIds,
  emptyRoutine,
  exerciseName,
  programExerciseFor,
  programReducer,
  programRequestBody,
  programToDraft,
  proposalExercises,
  routineProposalPayload,
  type ProgramAction,
  type ProgramDraft,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { ChoiceGroup } from '@/components/ChoiceGroup';
import { ExercisePickerList } from '@/components/ExercisePickerList';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { RoutineEditorFields } from '@/components/RoutineEditorFields';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { useExerciseSections, type ExerciseSource } from '@/hooks/useExerciseSections';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useExerciseLookups } from '@/hooks/useTraining';
import { useProClientOverview, useProClients, useSendProposal } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { newId } from '@/lib/id';

const FILTERS = Object.keys(MUSCLE_FILTERS) as MuscleFilter[];

/**
 * "Proponer una rutina" / "Proponer cambios en su rutina" (spec 022 AC12, D49): the routine editor of
 * spec 010 on a copy of the client's routine (or an empty one when they have none), with its sessions,
 * exercises, sets, reps and rest; the picker offers the catalog and the client's own exercises, never
 * the professional's. Sent with a note; the client's routine changes only when they accept (AC16). The
 * draft lives in memory only: leaving with changes asks first. Needs a connection to send.
 */
export default function ProposeRoutineScreen() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { clientId } = useLocalSearchParams<{ clientId: string }>();
  const today = useToday();
  // The client's routine and last workouts (their own exercises) and records (their recents).
  const overview = useProClientOverview(clientId, {
    from: addDays(today, -(PRO_LIMITS.overviewDaysMax - 1)),
    to: today,
  });
  const clients = useProClients();
  const k = t.pro.routineForm;
  const label =
    clients.data?.clients.find((c) => c.clientId === clientId)?.clientLabel ??
    overview.data?.client.clientLabel ??
    '';
  const gone = isApiError(overview.error) && overview.error.status === 404;
  const toClient = () =>
    router.canGoBack()
      ? router.back()
      : router.replace({ pathname: '/pro/client/[clientId]', params: { clientId } });

  if (overview.data?.training) {
    return (
      <RoutineComposer
        clientId={clientId}
        label={label}
        training={overview.data.training}
        reload={async () => (await overview.refetch()).data?.training?.program}
        onBack={toClient}
      />
    );
  }
  return (
    <Screen testID="pro-routine-screen">
      <BackLink fallback={{ pathname: '/pro/client/[clientId]', params: { clientId } }} />
      <AppText variant="title" accessibilityRole="header">
        {k.titleNew}
      </AppText>
      <OfflineBanner />
      {overview.data ? (
        <View style={styles.gap} testID="pro-routine-no-scope">
          <Notice tone="info" message={format(k.noScope, { label })} />
          <Button variant="secondary" label={format(k.back, { label })} onPress={toClient} />
        </View>
      ) : gone || isProAccessRefused(overview.error) ? (
        <View style={styles.gap} testID="pro-routine-gone">
          <Notice
            tone="info"
            message={gone ? t.pro.client.gone : errorMessage(overview.error, t)}
          />
          <Button
            variant="secondary"
            label={t.pro.client.backToPanel}
            onPress={() => router.replace('/pro')}
          />
        </View>
      ) : overview.isError ? (
        <View style={styles.gap} testID="pro-routine-load-error">
          <Notice tone="danger" message={t.pro.client.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void overview.refetch()}
          />
          <Button variant="ghost" label={format(k.back, { label })} onPress={toClient} />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

/** What the editor starts from: a copy of the client's routine, or an empty one built by hand. */
function startDraft(
  program: Program | null,
  k: { emptyName: string; emptySession: string },
): ProgramDraft {
  return program
    ? programToDraft(program)
    : emptyRoutine({ newId, name: k.emptyName, sessionName: k.emptySession });
}

/** Whether two drafts write the same routine (an unchanged copy is not worth proposing). */
const sameRoutine = (a: ProgramDraft, b: ProgramDraft) =>
  JSON.stringify(programRequestBody(a)) === JSON.stringify(programRequestBody(b));

function RoutineComposer({
  clientId,
  label,
  training,
  reload,
  onBack,
}: {
  clientId: string;
  label: string;
  training: ProClientTraining;
  /** Reads the overview again: the client's routine now. */
  reload: () => Promise<Program | null | undefined>;
  onBack: () => void;
}) {
  const { t, format } = useI18n();
  const online = useOnline();
  const send = useSendProposal();
  const k = t.pro.routineForm;
  // The routine copied: kept as it was when copied, so a later read never moves it under the edits.
  const [base, setBase] = useState<Program | null>(training.program);
  const [start, setStart] = useState(() => startDraft(training.program, k));
  const [draft, setDraft] = useState(start);
  const [picking, setPicking] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [discarded, setDiscarded] = useState(false);
  const [copying, setCopying] = useState(false);
  const unchanged = base !== null && sameRoutine(draft, start);
  const edited = draft !== start || note.trim() !== '';

  // The draft is in memory only: leaving with changes asks first; the picker goes back to the editor.
  usePreventRemove(!send.isSuccess && !discarded && (edited || picking !== null), ({ repeat }) => {
    if (picking !== null) return setPicking(null);
    setLeaving(() => repeat);
  });

  const dispatch = (action: ProgramAction) => {
    setDraft((current) => programReducer(current, action));
    send.reset();
  };

  const copyAgain = async () => {
    setCopying(true);
    try {
      const program = await reload();
      if (program === undefined) return;
      const next = startDraft(program, k);
      setBase(program);
      setStart(next);
      setDraft(next);
      send.reset();
    } finally {
      setCopying(false);
    }
  };

  if (picking !== null) {
    return (
      <ProposalExercisePicker
        label={label}
        training={training}
        onAdd={(exercises) => {
          dispatch({ type: 'addExercises', sessionId: picking, exercises });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    );
  }

  if (send.isSuccess) {
    return (
      <Screen testID="pro-routine-screen">
        <AppText variant="title" accessibilityRole="header">
          {base ? k.titleChange : k.titleNew}
        </AppText>
        <View style={styles.gap} testID="pro-routine-sent">
          <Notice tone="success" message={format(k.sent, { label })} />
          <Button variant="secondary" label={format(k.back, { label })} onPress={onBack} />
        </View>
      </Screen>
    );
  }

  const canSend = canSaveProgram(draft) && !unchanged;
  const submit = () => {
    if (!canSend) return;
    send.mutate({
      clientId,
      body: { payload: routineProposalPayload(draft, base), note: note.trim() || null },
    });
  };
  const stale = isApiError(send.error, 'stale');
  const failure = !send.isError || stale ? null : sendFailure(send.error, label, t, format);

  return (
    <Screen
      testID="pro-routine-screen"
      footer={
        // In the footer, so the question is in view however far the routine was scrolled.
        leaving ? (
          <Notice tone="warning" message={k.leave} testID="pro-routine-leave">
            <Button
              variant="danger"
              label={k.leaveYes}
              onPress={() => {
                setDiscarded(true);
                leaving();
              }}
              testID="pro-routine-leave-yes"
            />
            <Button variant="ghost" label={k.leaveNo} onPress={() => setLeaving(null)} />
          </Notice>
        ) : (
          <>
            {stale ? (
              <Notice
                tone="warning"
                message={format(k.stale, { label })}
                testID="pro-routine-stale"
              >
                <Button
                  variant="secondary"
                  label={k.copyAgain}
                  onPress={() => void copyAgain()}
                  loading={copying}
                  disabled={!online}
                  testID="pro-routine-copy-again"
                />
              </Notice>
            ) : null}
            {failure ? <Notice tone="danger" message={failure} testID="pro-routine-error" /> : null}
            {!canSaveProgram(draft) ? (
              <AppText variant="caption" tone="muted" testID="routine-cant-save">
                {t.routine.editor.cantSave}
              </AppText>
            ) : unchanged ? (
              <AppText variant="caption" tone="muted" testID="pro-routine-unchanged">
                {k.unchanged}
              </AppText>
            ) : null}
            <Button
              label={k.send}
              onPress={submit}
              loading={send.isPending}
              disabled={!online || !canSend || stale}
              testID="pro-routine-send"
            />
          </>
        )
      }
    >
      <BackLink fallback={{ pathname: '/pro/client/[clientId]', params: { clientId } }} />
      <AppText variant="title" accessibilityRole="header">
        {base ? k.titleChange : k.titleNew}
      </AppText>
      <OfflineBanner />
      <AppText>{format(base ? k.introChange : k.introNew, { label })}</AppText>
      <ClientTraining training={training} />
      <RoutineEditorFields draft={draft} dispatch={dispatch} onAddExercise={setPicking} />
      <TextField
        label={format(k.note, { label })}
        hint={k.noteHint}
        value={note}
        onChangeText={setNote}
        maxLength={PRO_LIMITS.noteMax}
        multiline
        testID="pro-routine-note"
      />
      {!online ? (
        <AppText variant="caption" tone="muted">
          {k.offline}
        </AppText>
      ) : null}
    </Screen>
  );
}

/** Why the API refused the routine, in words the professional can act on (409 `stale` aside). */
function sendFailure(
  error: unknown,
  label: string,
  t: ReturnType<typeof useI18n>['t'],
  format: ReturnType<typeof useI18n>['format'],
): string {
  const k = t.pro.routineForm;
  const fields = isApiError(error) ? Object.keys(error.fields) : [];
  if (isApiError(error, 'not_found') && fields.some((f) => f.startsWith('payload.program'))) {
    return format(k.exerciseGone, { label });
  }
  if (isApiError(error, 'validation_error') && fields.some((f) => f.includes('.exercises.'))) {
    return k.targetMismatch;
  }
  return errorMessage(error, t);
}

/**
 * What the trainer works with (Safety): the client's experience, equipment and injuries, next to the
 * routine. The app keeps its "see a professional" line for injuries on the client's side.
 */
function ClientTraining({ training }: { training: ProClientTraining }) {
  const { t, format } = useI18n();
  const k = t.pro.client;
  const w = t.routine.wizard;
  const lines = [
    training.trainingExperience
      ? format(k.experience, { value: w.experiences[training.trainingExperience] })
      : null,
    training.equipmentAccess
      ? format(k.equipment, { value: w.equipments[training.equipmentAccess] })
      : null,
    training.injuries ? format(k.injuries, { value: training.injuries }) : k.noInjuries,
  ].filter((line): line is string => line !== null);
  return (
    <View style={styles.lines} testID="pro-routine-client">
      {lines.map((line) => (
        <AppText key={line} variant="caption" tone="muted">
          {line}
        </AppText>
      ))}
    </View>
  );
}

/**
 * "Añadir ejercicios" of a proposal (D49): search, the client's recents and muscle chips over the
 * catalog and the client's own exercises, several in one visit. No "Crear ejercicio": it would be the
 * professional's, which the client could not use.
 */
function ProposalExercisePicker({
  label,
  training,
  onAdd,
  onClose,
}: {
  label: string;
  training: ProClientTraining;
  onAdd: (exercises: ReturnType<typeof programExerciseFor>[]) => void;
  onClose: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const { catalog, exercises: mine } = useExerciseLookups();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MuscleFilter | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const p = t.training.picker;
  const k = t.pro.routineForm.picker;
  const source = useMemo<ExerciseSource>(
    () => ({
      exercises: proposalExercises({
        exercises: mine,
        program: training.program,
        workouts: training.workouts,
      }),
      recentIds: clientRecentExerciseIds(training.records),
      recentsTitle: format(k.recents, { label }),
      ownTitle: format(k.own, { label }),
    }),
    [mine, training, format, k, label],
  );
  const sections = useExerciseSections(query, filter, source);
  const byId = useMemo(() => new Map(source.exercises.map((e) => [e.id, e])), [source]);

  const toggle = (exercise: Exercise) =>
    setSelected((ids) =>
      ids.includes(exercise.id) ? ids.filter((id) => id !== exercise.id) : [...ids, exercise.id],
    );
  const add = () =>
    onAdd(
      selected.flatMap((id) => {
        const e = byId.get(id);
        return e
          ? [programExerciseFor({ id: e.id, label: exerciseName(e, locale), tracking: e.tracking })]
          : [];
      }),
    );

  const noResults = query.trim() !== '' && sections.length === 0;
  let body;
  if (catalog.isPending) {
    body = (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel={t.common.loading}
        style={styles.loading}
      />
    );
  } else if (catalog.isError && !catalog.data) {
    body = (
      <View style={styles.gap}>
        <Notice tone="danger" message={p.loadError} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void catalog.refetch()} />
      </View>
    );
  } else {
    body = (
      <ExercisePickerList
        sections={sections}
        selected={selected}
        onPress={toggle}
        ownLabel={format(k.ownMark, { label })}
        header={
          noResults ? (
            <AppText tone="muted" testID="picker-no-results">
              {format(p.noResults, { query: query.trim() })}
            </AppText>
          ) : undefined
        }
        testID="picker-list"
      />
    );
  }

  return (
    <Screen
      scroll={false}
      testID="exercise-picker"
      footer={
        <>
          <Button
            label={selected.length ? format(p.add, { count: selected.length }) : p.addNone}
            disabled={selected.length === 0}
            onPress={add}
            testID="picker-add"
          />
          <Button variant="ghost" label={p.close} onPress={onClose} />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {p.title}
      </AppText>
      <AppText variant="caption" tone="muted">
        {format(k.hint, { label })}
      </AppText>
      <TextField
        label={p.search}
        value={query}
        onChangeText={setQuery}
        placeholder={p.placeholder}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        testID="picker-search"
      />
      {query.trim() ? null : (
        <ChoiceGroup
          label={p.filters}
          options={FILTERS.map((value) => ({ value, label: t.training.muscleFilters[value] }))}
          value={filter}
          onChange={(value) => setFilter(value === filter ? null : value)}
          layout="scroll"
          testID="picker-filter"
        />
      )}
      <View style={styles.list}>{body}</View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  lines: { gap: tokens.space.xs },
  loading: { marginVertical: tokens.space.xl },
  list: { flex: 1 },
});
