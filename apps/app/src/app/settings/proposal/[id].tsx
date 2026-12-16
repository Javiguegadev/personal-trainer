import type {
  ClientProposal,
  DietaryPrefs,
  ProposalContent,
  SafetyFlag,
  StoredTargets,
} from '@pt/contracts';
import { isApiError } from '@pt/api-client';
import {
  dailyTotals,
  dayMeals,
  formatList,
  formatNumber,
  formatWeekdayLongDay,
  planProposalChanges,
  planProposalDays,
  showsFoodNumbers,
  sortPlannedSessions,
} from '@pt/core';
import { PRO_LIMITS } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { MealSection } from '@/components/MealSection';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PlannedSessionRow } from '@/components/PlannedSessionRow';
import { RoutineSummary } from '@/components/RoutineSummary';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { useProposalText } from '@/hooks/useProposalText';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useAcceptProposal,
  useMe,
  usePlan,
  useProgram,
  useProposals,
  useRejectProposal,
} from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { setTodayView } from '@/lib/todayView';

type PlanContent = Extract<ProposalContent, { kind: 'plan' }>;
type Decision = 'accepted' | 'rejected';

/**
 * A professional's proposal (spec 022 AC14–AC18): who sent it and their note, then the change (the
 * days with their meals and sessions, the routine before and after, or the targets before and after),
 * and "Aceptar" or "Rechazar" with an optional reason. A plan over days already planned asks to
 * replace or add (AC15). Nothing changes until the client accepts; deciding needs a connection.
 */
export default function ProposalScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const proposals = useProposals();
  const proposal = proposals.data?.proposals.find((p) => p.id === id);
  const k = t.pro.proposals.screen;
  const toList = () =>
    router.canGoBack() ? router.back() : router.replace('/settings/my-professionals');

  return (
    <Screen testID="proposal-screen">
      <BackLink fallback="/settings/my-professionals" />
      <AppText variant="title" accessibilityRole="header">
        {k.title}
      </AppText>
      <OfflineBanner />
      {proposal ? (
        <ProposalView proposal={proposal} />
      ) : proposals.data ? (
        <View style={styles.gap} testID="proposal-gone">
          <Notice tone="info" message={k.gone} />
          <Button variant="secondary" label={k.backToList} onPress={toList} />
        </View>
      ) : proposals.isError ? (
        <View style={styles.gap} testID="proposal-load-error">
          <Notice tone="danger" message={k.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void proposals.refetch()}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

function ProposalView({ proposal }: { proposal: ClientProposal }) {
  const { t, format } = useI18n();
  const proText = useProText();
  const text = useProposalText();
  const now = useNow(60_000);
  const today = useToday();
  const me = useMe();
  // Here, not in the decision block: that block leaves once the proposal is decided, before a
  // callback of its own could say what happened.
  const accept = useAcceptProposal();
  const reject = useRejectProposal();
  const decided: Decision | null = accept.isSuccess
    ? 'accepted'
    : reject.isSuccess
      ? 'rejected'
      : null;
  const k = t.pro.proposals.screen;
  const { content } = proposal;
  const flags = me.data?.profile?.safetyFlags ?? [];
  const targets = me.data?.targets ?? null;
  const pending = proposal.status === 'pending';

  return (
    <>
      <AppText weight="semibold" testID="proposal-summary">
        {text.summary(proposal)}
      </AppText>
      <AppText variant="caption" tone="muted">
        {format(k.sentAt, { when: proText.moment(proposal.sentAt, now) })}
        {pending && proposal.expiresAt
          ? ` · ${format(k.expires, { when: proText.moment(proposal.expiresAt, now) })}`
          : ''}
      </AppText>
      {pending ? null : (
        <AppText weight="bold" testID="proposal-status">
          {text.status(proposal, now)}
        </AppText>
      )}
      {decided ? <DecidedNotice decision={decided} kind={content.kind} /> : null}
      {proposal.status === 'rejected' && proposal.reason ? (
        <AppText tone="muted" testID="proposal-reason">
          {format(k.yourReason, { reason: proposal.reason })}
        </AppText>
      ) : null}
      {proposal.note ? (
        <Card title={format(k.note, { name: text.name(proposal) })} testID="proposal-note">
          <AppText>{proposal.note}</AppText>
        </Card>
      ) : null}
      {content.kind === 'plan' ? (
        <PlanProposal
          content={content}
          today={today}
          flags={flags}
          targets={targets}
          prefs={me.data?.dietaryPrefs ?? null}
          pending={pending}
        />
      ) : content.kind === 'routine' ? (
        <RoutineProposal content={content} />
      ) : (
        <TargetsProposal proposed={content.targets} current={targets} flags={flags} />
      )}
      {pending ? (
        <ProposalDecision proposal={proposal} today={today} accept={accept} reject={reject} />
      ) : null}
    </>
  );
}

/** After "Aceptar" or "Rechazar" on this screen: what happened, and where the change now lives. */
function DecidedNotice({ decision, kind }: { decision: Decision; kind: ProposalContent['kind'] }) {
  const { t } = useI18n();
  const router = useRouter();
  const k = t.pro.proposals.screen;
  if (decision === 'rejected') {
    return <Notice tone="info" message={k.rejected} testID="proposal-rejected" />;
  }
  return (
    <Notice tone="success" message={k.accepted[kind]} testID="proposal-accepted">
      {kind === 'plan' ? (
        <Button
          variant="secondary"
          label={k.openWeek}
          onPress={() => {
            setTodayView('week');
            router.navigate('/');
          }}
          testID="proposal-open-week"
        />
      ) : kind === 'routine' ? (
        <Button
          variant="secondary"
          label={k.openRoutine}
          onPress={() => router.navigate('/training/routine')}
          testID="proposal-open-routine"
        />
      ) : null}
    </Notice>
  );
}

/**
 * The days of a plan proposal (AC14): each day's meals and sessions as they would be planned, with the
 * day's kcal against the targets in use (none under `ed_soft_stop`), and the client's allergies and
 * diet next to them (the catalog cannot check them). A day already passed is not added (D34).
 */
function PlanProposal({
  content,
  today,
  flags,
  targets,
  prefs,
  pending,
}: {
  content: PlanContent;
  today: string;
  flags: readonly SafetyFlag[];
  targets: StoredTargets | null;
  prefs: DietaryPrefs | null;
  /** The allergies notice and "no se añadirá" are for the decision only. */
  pending: boolean;
}) {
  const { t, format, locale } = useI18n();
  const k = t.pro.proposals.screen;
  const showNumbers = showsFoodNumbers(flags);
  const kcal = (value: number) => formatNumber(Math.round(value), locale);
  const hasMeals = content.mealItems.length > 0;
  const prefLines = prefs
    ? [
        format(k.diet, { diet: t.onboarding.form.dietOptions[prefs.dietType] }),
        prefs.allergies.length > 0
          ? format(k.allergies, { list: prefs.allergies.join(', ') })
          : null,
      ].filter((line): line is string => line !== null)
    : [];

  return (
    <View style={styles.section} testID="proposal-plan">
      {pending && hasMeals && prefLines.length > 0 ? (
        <Notice tone="info" title={k.checkFoods} testID="proposal-prefs">
          {prefLines.map((line) => (
            <AppText key={line}>{line}</AppText>
          ))}
        </Notice>
      ) : null}
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {k.days}
      </AppText>
      {planProposalDays(content).map((day) => {
        const items = content.mealItems.filter((item) => item.localDate === day);
        const meals = dayMeals([], day, flags, items);
        const sessions = sortPlannedSessions(content.workouts.filter((w) => w.localDate === day));
        const passed = pending && day < today;
        const dayKcal = dailyTotals(items).kcal;
        return (
          <View key={day} style={styles.gap} testID={`proposal-day-${day}`}>
            <AppText weight="bold" tone={passed ? 'muted' : undefined}>
              {passed
                ? `${formatWeekdayLongDay(day, locale)} · ${k.passed}`
                : formatWeekdayLongDay(day, locale)}
            </AppText>
            {showNumbers && items.length > 0 ? (
              <AppText variant="caption" tone="muted" testID={`proposal-day-${day}-kcal`}>
                {targets
                  ? format(k.dayKcal, { kcal: kcal(dayKcal), target: kcal(targets.kcal) })
                  : format(k.dayKcalNoTarget, { kcal: kcal(dayKcal) })}
              </AppText>
            ) : null}
            {meals.map((meal) => (
              <MealSection
                key={meal.mealType}
                meal={meal.mealType}
                items={[]}
                showNumbers={showNumbers}
                pendingIds={[]}
                repeatable={null}
                planned={meal.pending}
              />
            ))}
            {sessions.length > 0 ? (
              <Card title={k.sessions}>
                {sessions.map((session) => (
                  <PlannedSessionRow key={session.id} planned={session} action={null} />
                ))}
              </Card>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** A routine proposal (AC14): the routine now and the one proposed. */
function RoutineProposal({ content }: { content: Extract<ProposalContent, { kind: 'routine' }> }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const program = useProgram();
  const k = t.pro.proposals.screen;
  return (
    <>
      <Card title={k.routineNow} testID="proposal-routine-now">
        {program.isSuccess ? (
          program.data ? (
            <RoutineSummary program={program.data} />
          ) : (
            <AppText tone="muted">{k.noRoutine}</AppText>
          )
        ) : program.isError ? (
          <AppText tone="muted">{errorMessage(program.error, t)}</AppText>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
        )}
      </Card>
      <Card title={k.routineProposed} testID="proposal-routine-proposed">
        <RoutineSummary program={content.program} />
      </Card>
    </>
  );
}

/** A targets proposal (AC14, AC17): the targets in use and the ones proposed, side by side. */
function TargetsProposal({
  proposed,
  current,
  flags,
}: {
  proposed: Extract<ProposalContent, { kind: 'targets' }>['targets'];
  current: StoredTargets | null;
  flags: readonly SafetyFlag[];
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const k = t.pro.proposals.screen;
  if (!showsFoodNumbers(flags)) {
    return <AppText testID="proposal-targets-hidden">{k.targetsHidden}</AppText>;
  }
  const kcal = (value: number) => format(k.kcal, { value: formatNumber(value, locale) });
  const grams = (value: number) => format(k.grams, { value: formatNumber(value, locale) });
  const rows = [
    { key: 'kcal', label: k.rows.kcal, now: current?.kcal, next: proposed.kcal, unit: kcal },
    {
      key: 'protein',
      label: k.rows.protein,
      now: current?.proteinG,
      next: proposed.proteinG,
      unit: grams,
    },
    { key: 'carbs', label: k.rows.carbs, now: current?.carbsG, next: proposed.carbsG, unit: grams },
    { key: 'fat', label: k.rows.fat, now: current?.fatG, next: proposed.fatG, unit: grams },
  ];
  return (
    <Card title={k.targetsTitle} testID="proposal-targets">
      <View style={[styles.row, styles.rowHead, { borderBottomColor: colors.border }]}>
        <View style={styles.cellLabel} />
        <AppText variant="caption" tone="muted" style={styles.cell}>
          {k.targetsNow}
        </AppText>
        <AppText variant="caption" tone="muted" style={styles.cell}>
          {k.targetsProposed}
        </AppText>
      </View>
      {rows.map((row) => (
        <View key={row.key} style={styles.row} testID={`proposal-targets-${row.key}`}>
          <AppText style={styles.cellLabel}>{row.label}</AppText>
          <AppText tone="muted" style={styles.cell}>
            {row.now === undefined ? k.noTargets : row.unit(row.now)}
          </AppText>
          <AppText weight="bold" style={styles.cell}>
            {row.unit(row.next)}
          </AppText>
        </View>
      ))}
      <AppText variant="caption" tone="muted">
        {k.targetsInfo}
      </AppText>
    </Card>
  );
}

/**
 * "Aceptar" and "Rechazar" (AC15–AC18). A plan whose days hold planned items of what it brings asks
 * to replace them or add (D27); adding past a day's limits answers 400 `replacePlanned`, and only
 * "Sustituir" is left. A routine changed since answers 409 `stale` (AC16).
 */
function ProposalDecision({
  proposal,
  today,
  accept,
  reject,
}: {
  proposal: ClientProposal;
  today: string;
  accept: ReturnType<typeof useAcceptProposal>;
  reject: ReturnType<typeof useRejectProposal>;
}) {
  const { t, format, locale } = useI18n();
  const online = useOnline();
  const text = useProposalText();
  const { content } = proposal;
  const plan = usePlan(today, { enabled: content.kind === 'plan' });
  const [choosing, setChoosing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const k = t.pro.proposals.screen;
  const busy = accept.isPending || reject.isPending;

  const occupied =
    content.kind === 'plan' && plan.data
      ? planProposalChanges({
          proposalId: proposal.id,
          content,
          plan: plan.data,
          today,
          replace: false,
          recordedAt: proposal.sentAt,
        }).occupiedDays
      : [];
  const tooMany =
    isApiError(accept.error, 'validation_error') && 'replacePlanned' in accept.error.fields;
  const stale = isApiError(accept.error, 'stale');

  const decide = (replacePlanned?: boolean) =>
    accept.mutate({ id: proposal.id, kind: content.kind, replacePlanned });

  return (
    <View style={styles.section} testID="proposal-decision">
      <AppText tone="muted">{k.decides}</AppText>
      {stale ? (
        <Notice tone="warning" message={k.stale} testID="proposal-stale" />
      ) : tooMany ? (
        <Notice tone="warning" message={k.tooMany} testID="proposal-too-many" />
      ) : accept.isError ? (
        <Notice tone="danger" message={errorMessage(accept.error, t)} testID="proposal-error" />
      ) : null}
      {choosing || tooMany ? (
        <Notice
          tone="warning"
          title={k.occupiedTitle}
          message={
            occupied.length > 0
              ? format(k.occupied, {
                  days: formatList(
                    occupied.map((day) => formatWeekdayLongDay(day, locale)),
                    locale,
                  ),
                })
              : undefined
          }
          testID="proposal-occupied"
        >
          <AppText variant="caption">{k.replaceHint}</AppText>
          <Button
            label={k.replace}
            onPress={() => decide(true)}
            loading={accept.isPending && accept.variables.replacePlanned === true}
            disabled={!online || busy}
            testID="proposal-replace"
          />
          {tooMany ? null : (
            <Button
              variant="secondary"
              label={k.add}
              onPress={() => decide(false)}
              loading={accept.isPending && accept.variables.replacePlanned === false}
              disabled={!online || busy}
              testID="proposal-add"
            />
          )}
          <Button
            variant="ghost"
            label={k.cancel}
            onPress={() => {
              setChoosing(false);
              accept.reset();
            }}
          />
        </Notice>
      ) : (
        <Button
          label={k.accept}
          onPress={() => (occupied.length > 0 ? setChoosing(true) : decide(false))}
          loading={accept.isPending}
          disabled={!online || busy || stale || (content.kind === 'plan' && plan.isPending)}
          testID="proposal-accept"
        />
      )}
      {rejecting ? (
        <View style={styles.gap} testID="proposal-reject-form">
          <TextField
            label={format(k.reason, { name: text.name(proposal) })}
            hint={k.reasonHint}
            value={reason}
            onChangeText={setReason}
            maxLength={PRO_LIMITS.reasonMax}
            multiline
            testID="proposal-reason-field"
          />
          {reject.isError ? <Notice tone="danger" message={errorMessage(reject.error, t)} /> : null}
          <Button
            variant="danger"
            label={k.rejectYes}
            onPress={() => reject.mutate({ id: proposal.id, reason: reason.trim() || null })}
            loading={reject.isPending}
            disabled={!online || busy}
            testID="proposal-reject-yes"
          />
          <Button variant="ghost" label={k.cancel} onPress={() => setRejecting(false)} />
        </View>
      ) : (
        <Button
          variant="ghost"
          label={k.reject}
          onPress={() => setRejecting(true)}
          disabled={busy}
          testID="proposal-reject"
        />
      )}
      {!online ? (
        <AppText variant="caption" tone="muted" testID="proposal-offline">
          {k.offline}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  section: { gap: tokens.space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    minHeight: tokens.layout.minTouchTarget,
  },
  rowHead: { borderBottomWidth: StyleSheet.hairlineWidth },
  cellLabel: { flex: 1.2 },
  cell: { flex: 1, textAlign: 'right' },
});
