import { IsoDateSchema, type Profile } from '@pt/contracts';
import {
  canEditWaterDay,
  checkWaterDay,
  formatLongDate,
  formatMinuteOfDay,
  localMinuteOf,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useDayLabel } from '@/components/DaySelector';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { SyncBadge } from '@/components/SyncBadge';
import { ToggleChips } from '@/components/ToggleChips';
import { WaterOwnTarget } from '@/components/WaterOwnTarget';
import { WaterQuickAdd } from '@/components/WaterQuickAdd';
import { WaterRejectedNotice } from '@/components/WaterRejectedNotice';
import { WaterSummary } from '@/components/WaterSummary';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWaterActions, useWaterDayView } from '@/hooks/useWater';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { useWaterPartText } from '@/hooks/useWaterPartText';
import { useWaterUndo } from '@/hooks/useWaterUndo';
import { useMe } from '@/lib/api';

/**
 * The water of one day (spec 023 AC7): the entries with their time, each can be deleted (D18), the
 * drinks of the food log (read-only), "Por qué 2,4 L" with each part in words, the hot-day chip, the
 * user's own target, and the last 7 days (never with `ed_soft_stop`, AC11). Today and the 6 days
 * before can be changed (AC12, D17); older days are read-only. Works offline from the cache (AC8).
 */
export default function WaterDayRoute() {
  const { t } = useI18n();
  const me = useMe();
  const today = useToday();
  const params = useLocalSearchParams<{ date: string }>();
  if (!me.data?.profile) return <BlockingState />;

  const parsed = IsoDateSchema.safeParse(params.date);
  const date =
    parsed.success && checkWaterDay({ localDate: parsed.data, today }, new Date()) === null
      ? parsed.data
      : null;
  if (date === null) {
    return (
      <Screen testID="water-screen">
        <BackLink fallback="/" />
        <Notice tone="info" message={t.water.detail.invalid} testID="water-unavailable" />
      </Screen>
    );
  }
  return <WaterDayScreen key={date} date={date} profile={me.data.profile} />;
}

function WaterDayScreen({ date, profile }: { date: string; profile: Profile }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { query, day, view, today, pending } = useWaterDayView(date, profile);
  const actions = useWaterActions(date);
  const undo = useWaterUndo(actions, profile.units);
  const fmt = useWaterFormat(profile.units);
  const partText = useWaterPartText(profile.units);
  const dayLabel = useDayLabel(today);
  const editable = canEditWaterDay(date, today);
  const isToday = date === today;
  const d = t.water.detail;

  let body;
  if (!day || !view) {
    if (query.isError) {
      body = (
        <View style={styles.gap}>
          <Notice tone="danger" message={d.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void query.refetch()}
            testID="water-retry"
          />
        </View>
      );
    } else if (query.fetchStatus === 'paused') {
      body = <Notice tone="info" message={d.offline} testID="water-offline" />;
    } else {
      body = <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />;
    }
  } else {
    const { target } = day;
    const time = (iso: string) => formatMinuteOfDay(localMinuteOf(iso), locale);
    body = (
      <>
        <Card title={dayLabel(date)} testID="water-day-card">
          <WaterSummary
            view={view}
            source={target.source}
            units={profile.units}
            showLeft={isToday}
          />
          {view.caution ? (
            <Notice tone="warning" message={t.water.caution} testID="water-caution" />
          ) : null}
          {editable ? (
            <WaterQuickAdd
              actions={actions}
              countedMl={view.totalMl}
              units={profile.units}
              onAdded={(entry) => undo.offer({ kind: 'added', entry })}
            />
          ) : (
            <AppText variant="caption" tone="muted" testID="water-read-only">
              {d.readOnly}
            </AppText>
          )}
        </Card>

        <Card title={d.entries} testID="water-entries">
          {day.entries.length === 0 ? (
            <AppText tone="muted" testID="water-no-entries">
              {d.noEntries}
            </AppText>
          ) : (
            <View>
              {day.entries.map((entry) => (
                <View key={entry.id} style={styles.row} testID={`water-entry-${entry.id}`}>
                  <AppText style={styles.grow}>
                    {time(entry.drankAt)} · {fmt.entry(entry.ml)}
                  </AppText>
                  {editable ? (
                    <Button
                      variant="ghost"
                      label={d.delete}
                      accessibilityLabel={format(d.deleteA11y, {
                        amount: fmt.entry(entry.ml),
                        time: time(entry.drankAt),
                      })}
                      onPress={() => {
                        actions.remove(entry);
                        undo.offer({ kind: 'deleted', entry });
                      }}
                      testID={`water-entry-delete-${entry.id}`}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </Card>

        {view.drinks.length > 0 ? (
          <Card title={d.otherDrinks} testID="water-drinks">
            <AppText weight="semibold" testID="water-drinks-total">
              {format(d.otherDrinksTotal, fmt.parts(view.foodLogMl))}
            </AppText>
            <View>
              {view.drinks.map((drink) => (
                <View key={drink.mealItemId} style={styles.row}>
                  <AppText style={styles.grow}>
                    {format(d.drink, { label: drink.label, meal: t.food.meals[drink.mealType] })}
                  </AppText>
                  <AppText tone="muted">{fmt.entry(drink.ml)}</AppText>
                </View>
              ))}
            </View>
            <AppText variant="caption" tone="muted">
              {d.otherDrinksHint}
            </AppText>
          </Card>
        ) : null}

        <Card
          title={
            target.source === 'computed' && target.ml !== null
              ? format(d.why, fmt.parts(target.ml))
              : d.target
          }
          testID="water-target"
        >
          {target.source === 'computed' ? (
            <View style={styles.gap} testID="water-parts">
              {target.parts.map((part) => (
                <AppText key={part.kind} testID={`water-part-${part.kind}`}>
                  {partText(part, { isToday, plain: view.showsHistory })}
                </AppText>
              ))}
            </View>
          ) : null}
          {target.source === 'custom' && target.ml !== null ? (
            <AppText testID="water-why-custom">{format(d.whyCustom, fmt.parts(target.ml))}</AppText>
          ) : null}
          {target.source === 'computed' && editable ? (
            <ToggleChips
              label={isToday ? t.water.hotDay : t.water.hotDayPast}
              showLabel={false}
              options={[{ value: 'hot', label: isToday ? t.water.hotDay : t.water.hotDayPast }]}
              selected={day.hotDay ? ['hot'] : []}
              onToggle={() => actions.setHotDay(!day.hotDay)}
              testID="water-hot-day"
            />
          ) : null}
          <WaterOwnTarget
            target={target}
            input={day.targetInput}
            units={profile.units}
            actions={actions}
          />
        </Card>

        {view.showsHistory ? (
          <Card title={d.week} testID="water-week">
            <View>
              {day.week.map((line) => {
                const text =
                  line.targetMl === null
                    ? format(d.weekLineNoTarget, {
                        total: fmt.parts(line.totalMl).value,
                        unit: fmt.parts(line.totalMl).unit,
                      })
                    : format(d.weekLine, {
                        total: fmt.parts(line.totalMl).value,
                        target: fmt.parts(line.targetMl).value,
                        unit: fmt.parts(line.targetMl).unit,
                      });
                const current = line.localDate === date;
                return (
                  <Pressable
                    key={line.localDate}
                    role="link"
                    accessibilityLabel={`${format(d.weekDayA11y, { date: formatLongDate(line.localDate, locale) })}: ${text}`}
                    accessibilityState={{ selected: current }}
                    disabled={current}
                    onPress={() =>
                      router.push({ pathname: '/water/[date]', params: { date: line.localDate } })
                    }
                    style={({ pressed }) => [styles.weekRow, { opacity: pressed ? 0.7 : 1 }]}
                    testID={`water-week-${line.localDate}`}
                  >
                    <AppText weight={current ? 'bold' : 'regular'} style={styles.grow}>
                      {dayLabel(line.localDate)}
                    </AppText>
                    <AppText weight={current ? 'bold' : 'regular'}>{text}</AppText>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        ) : null}
      </>
    );
  }

  return (
    <Screen testID="water-screen" footer={undo.toast ?? undefined}>
      <BackLink fallback="/" />
      <View style={styles.header}>
        <AppText variant="title" style={styles.grow}>
          {d.title}
        </AppText>
        {pending ? <SyncBadge /> : null}
      </View>
      <AppText tone="muted" testID="water-date">
        {formatLongDate(date, locale)}
      </AppText>
      <OfflineBanner />
      <WaterRejectedNotice units={profile.units} />
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.xs },
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  grow: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    minHeight: tokens.layout.minTouchTarget,
  },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    minHeight: tokens.layout.minTouchTarget,
  },
});
