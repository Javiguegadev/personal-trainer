import { PRO_LIMITS, type ProClientOverview, type Units } from '@pt/contracts';
import { isApiError, isProAccessRefused } from '@pt/api-client';
import {
  addDays,
  cmToFeetInches,
  formatDecimal,
  formatShortDate,
  formatWeekdayDay,
  moveWeek,
  weekNavigation,
  weekRows,
  weekStartOf,
  weightAverageSeries,
  weightTrend,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ProClientManage } from '@/components/ProClientManage';
import { ProClientProposals } from '@/components/ProClientProposals';
import { ProClientTraining } from '@/components/ProClientTraining';
import { Screen } from '@/components/Screen';
import { TargetsCard } from '@/components/TargetsCard';
import { WeekDayRow } from '@/components/WeekDayRow';
import { WeightChart } from '@/components/WeightChart';
import { useCheckinText } from '@/hooks/useCheckinText';
import { useI18n } from '@/hooks/useI18n';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWeightFormat } from '@/hooks/useWeightFormat';
import { useMe, useProClientOverview, useProClients } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const EMPTY_WEEK = { workBlocks: [], plannedActivities: [] };

/**
 * A client's screen for their professional (spec 022 AC8, AC10): read only and within the scopes the
 * API sends: who they are, the week view with the plan and the logs (each day opens its detail), the
 * weight and the targets (nutrition), the routine and the records (training). Under `ed_soft_stop`
 * the professional still sees the numbers, with "Este cliente no ve cifras" (D7). Kept in memory only.
 */
export default function ProClientScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { clientId } = useLocalSearchParams<{ clientId: string }>();
  const clients = useProClients();
  const link = clients.data?.clients.find((c) => c.clientId === clientId);
  // The week shown is the one asked for: this week of the device (Spain only in the beta, D11).
  const today = useToday();
  const [weekStart, setWeekStart] = useState(() => weekStartOf(today));
  const from = weekStart;
  const overview = useProClientOverview(clientId, { from, to: addDays(from, 6) });
  const k = t.pro.client;
  const gone = isApiError(overview.error) && overview.error.status === 404;
  // The panel's list is updated when the name is saved; the overview keeps the one it read.
  const title = link?.clientLabel ?? overview.data?.client.clientLabel;

  return (
    <Screen testID="pro-client-screen">
      <BackLink fallback="/pro" />
      {title ? (
        <AppText variant="title" accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      <OfflineBanner />
      {overview.data ? (
        <Overview
          clientId={clientId}
          data={overview.data}
          label={link?.clientLabel ?? overview.data.client.clientLabel}
          weekStart={weekStart}
          onWeek={setWeekStart}
          loading={overview.isPlaceholderData}
        />
      ) : gone || isProAccessRefused(overview.error) ? (
        <View style={styles.gap} testID="pro-client-gone">
          <Notice tone="info" message={gone ? k.gone : errorMessage(overview.error, t)} />
          <Button
            variant="secondary"
            label={k.backToPanel}
            onPress={() => router.replace('/pro')}
          />
        </View>
      ) : overview.isError ? (
        <View style={styles.gap} testID="pro-client-load-error">
          <Notice tone="danger" message={k.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void overview.refetch()}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

function Overview({
  clientId,
  label,
  data,
  weekStart,
  onWeek,
  loading,
}: {
  clientId: string;
  label: string;
  data: ProClientOverview;
  weekStart: string;
  onWeek: (weekStart: string) => void;
  loading: boolean;
}) {
  const { t, format } = useI18n();
  const text = useProText();
  const units: Units = useMe({ enabled: false }).data?.profile?.units ?? 'metric';
  const { client, nutrition, training } = data;
  const k = t.pro.client;

  return (
    <>
      <AppText testID="pro-client-scopes">
        {format(k.scopes, { scopes: text.scopesInline(client.scopes) })}
      </AppText>
      <AppText variant="caption" tone="muted">
        {k.readOnly}
      </AppText>
      {client.numbersHidden ? (
        <Notice
          tone="warning"
          title={k.numbersHidden}
          message={k.numbersHiddenText}
          testID="pro-client-numbers-hidden"
        />
      ) : null}
      <About data={data} units={units} />
      <Week
        clientId={clientId}
        data={data}
        weekStart={weekStart}
        onWeek={onWeek}
        loading={loading}
      />
      <ProClientProposals
        clientId={clientId}
        label={label}
        nutrition={nutrition}
        training={training}
      />
      {nutrition ? (
        <>
          {nutrition.targets ? (
            <TargetsCard
              status="ready"
              title={k.targets}
              targets={nutrition.targets}
              breakdown={nutrition.breakdown}
            />
          ) : (
            <Notice tone="info" message={k.noTargets} testID="pro-client-no-targets" />
          )}
          <Weight data={data} units={units} />
        </>
      ) : null}
      {training ? <ProClientTraining training={training} units={units} /> : null}
      <Checkins data={data} weekStart={weekStart} />
      <ProClientManage linkId={client.linkId} label={label} />
    </>
  );
}

/** Who the client is, within the scopes (the lists of the Assumptions). */
function About({ data, units }: { data: ProClientOverview; units: Units }) {
  const { t, format, locale } = useI18n();
  const fmt = useWeightFormat(units);
  const { client, nutrition, training } = data;
  const k = t.pro.client;
  const f = t.onboarding.form;
  const list = (items: readonly string[]) => items.join(', ');
  const height = (cm: number) =>
    units === 'metric'
      ? format(t.aboutMe.values.heightCm, { cm: formatDecimal(cm, locale) })
      : (({ feet, inches }) =>
          format(t.aboutMe.values.heightFt, { ft: String(feet), in: String(inches) }))(
          cmToFeetInches(cm),
        );
  const prefs = nutrition?.dietaryPrefs;
  const lines = [
    format(k.sexAge, { sex: f.sexOptions[client.sex], age: String(client.age) }),
    nutrition ? format(k.height, { value: height(nutrition.heightCm) }) : null,
    nutrition ? format(k.goal, { goal: f.goalOptions[nutrition.goal] }) : null,
    nutrition?.targetWeightKg
      ? format(k.targetWeight, { value: fmt.weight(nutrition.targetWeightKg) })
      : null,
    prefs ? format(k.diet, { diet: f.dietOptions[prefs.dietType] }) : null,
    prefs && prefs.allergies.length > 0
      ? format(k.allergies, { list: list(prefs.allergies) })
      : null,
    prefs && prefs.dislikes.length > 0 ? format(k.dislikes, { list: list(prefs.dislikes) }) : null,
    prefs && prefs.restrictions.length > 0
      ? format(k.restrictions, { list: list(prefs.restrictions) })
      : null,
    training?.trainingFocus
      ? format(k.focus, { focus: f.focusOptions[training.trainingFocus] })
      : null,
    training?.trainingExperience
      ? format(k.experience, { value: t.routine.wizard.experiences[training.trainingExperience] })
      : null,
    training?.equipmentAccess
      ? format(k.equipment, { value: t.routine.wizard.equipments[training.equipmentAccess] })
      : null,
    training
      ? training.injuries
        ? format(k.injuries, { value: training.injuries })
        : k.noInjuries
      : null,
  ].filter((line): line is string => line !== null);

  return (
    <Card title={k.about} testID="pro-client-about">
      <View style={styles.lines}>
        {lines.map((line) => (
          <AppText key={line}>{line}</AppText>
        ))}
      </View>
    </Card>
  );
}

/**
 * The week view of spec 010 for the client's week: the typical week (training scope), the logs and the
 * plan within the scopes. The professional sees the numbers (D7), so no safety flag hides them here.
 */
function Week({
  clientId,
  data,
  weekStart,
  onWeek,
  loading,
}: {
  clientId: string;
  data: ProClientOverview;
  weekStart: string;
  onWeek: (weekStart: string) => void;
  loading: boolean;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { client, nutrition, training } = data;
  const today = client.today;
  const nav = weekNavigation(weekStart, today);
  const v = t.week.view;
  const rows = weekRows({
    weekStart,
    today,
    week: training
      ? { workBlocks: training.week.workBlocks, plannedActivities: training.plannedActivities }
      : EMPTY_WEEK,
    items: nutrition?.mealItems ?? [],
    workouts: training?.workouts ?? [],
    flags: [],
    checkins: training?.checkins ?? [],
    plan: { mealItems: nutrition?.plannedMeals ?? [], workouts: training?.plannedWorkouts ?? [] },
    targetKcal: nutrition?.targets?.kcal ?? null,
  });
  const yearOf = (date: string) => date.slice(0, 4) !== today.slice(0, 4);

  return (
    <View style={styles.section} testID="pro-client-week">
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {t.pro.client.week}
      </AppText>
      <View style={styles.header}>
        <Button
          variant="secondary"
          label="‹"
          accessibilityLabel={v.previous}
          disabled={!nav.canGoBack}
          onPress={() => onWeek(moveWeek(weekStart, -1, today))}
          testID="pro-week-previous"
        />
        <View style={styles.range}>
          <AppText weight="bold" testID="pro-week-range">
            {format(v.range, {
              from: formatShortDate(weekStart, locale),
              to: formatShortDate(addDays(weekStart, 6), locale, yearOf(weekStart)),
            })}
          </AppText>
          {loading ? (
            <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
          ) : null}
        </View>
        <Button
          variant="secondary"
          label="›"
          accessibilityLabel={v.next}
          disabled={!nav.canGoForward}
          onPress={() => onWeek(moveWeek(weekStart, 1, today))}
          testID="pro-week-next"
        />
      </View>
      {nav.isCurrent ? null : (
        <View style={styles.current}>
          <Button
            variant="ghost"
            label={v.current}
            onPress={() => onWeek(weekStartOf(today))}
            testID="pro-week-current"
          />
        </View>
      )}
      {rows.map((row) => (
        <WeekDayRow
          key={row.date}
          row={row}
          targetKcal={nutrition?.targets?.kcal ?? null}
          onPress={() =>
            router.push({
              pathname: '/pro/client/[clientId]/[date]',
              params: { clientId, date: row.date },
            })
          }
        />
      ))}
    </View>
  );
}

/** The weight series of the last 3 months and its 7-day average (nutrition scope). */
function Weight({ data, units }: { data: ProClientOverview; units: Units }) {
  const { t, format, locale } = useI18n();
  const fmt = useWeightFormat(units);
  const weights = data.nutrition?.weights ?? [];
  const trend = weightTrend(weights, data.to);
  const p = t.progress;
  const k = t.pro.client;
  return (
    <Card title={k.weight} testID="pro-client-weight">
      {weights.length === 0 ? (
        <AppText tone="muted">{k.weightEmpty}</AppText>
      ) : (
        <>
          <WeightChart
            entries={weights}
            average={weightAverageSeries(weights)}
            today={data.to}
            days={PRO_LIMITS.weightDays}
            units={units}
          />
          <View style={styles.lines} testID="pro-client-trend">
            {trend.last ? (
              <AppText>
                {format(p.last, {
                  value: fmt.weight(trend.last.weightKg),
                  date: formatShortDate(trend.last.localDate, locale),
                })}
              </AppText>
            ) : null}
            {trend.averageKg === null ? null : (
              <AppText>{format(p.average, { value: fmt.weight(trend.averageKg) })}</AppText>
            )}
            {trend.changePerWeekKg === null ? null : (
              <AppText>{format(p.change, { value: fmt.change(trend.changePerWeekKg) })}</AppText>
            )}
          </View>
        </>
      )}
    </Card>
  );
}

/**
 * The check-ins of the week shown (AC8): the whole check-in with the training scope, only the sleep and
 * the stress with nutrition alone.
 */
function Checkins({ data, weekStart }: { data: ProClientOverview; weekStart: string }) {
  const { t, locale } = useI18n();
  const checkinText = useCheckinText({ onThisDevice: false });
  const k = t.pro.client;
  const end = addDays(weekStart, 6);
  const checkins = (data.training?.checkins ?? data.nutrition?.checkins ?? [])
    .filter((c) => c.localDate >= weekStart && c.localDate <= end)
    .map((c) => ({ date: c.localDate, lines: checkinText.lines(c) }))
    .filter((c) => c.lines.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <Card title={k.checkins} testID="pro-client-checkins">
      {checkins.length === 0 ? (
        <AppText tone="muted">{k.noCheckins}</AppText>
      ) : (
        <View style={styles.lines}>
          {checkins.map((c) => (
            <AppText key={c.date}>
              <AppText weight="semibold">{`${formatWeekdayDay(c.date, locale)}: `}</AppText>
              {c.lines.join(' · ')}
            </AppText>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  lines: { gap: tokens.space.xs },
  section: { gap: tokens.space.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  range: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
  current: { alignSelf: 'flex-start' },
});
