import { WATER_LIMITS, type Profile, type WaterEntry } from '@pt/contracts';
import { waterAmountToMl, waterAmountUnits, waterOwnTargetToMl } from '@pt/core';
import { tokens } from '@pt/ui';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useWaterActions, useWaterDayView } from '@/hooks/useWater';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';
import { SyncBadge } from './SyncBadge';
import { ToggleChips } from './ToggleChips';
import { UndoToast } from './UndoToast';
import { WaterAmountForm } from './WaterAmountForm';

/** How long an added entry can be undone (AC5). */
export const WATER_UNDO_MS = 5000;

type Panel = 'closed' | 'amount' | 'target';

/**
 * The water block of "Today" (spec 023 AC5, AC9–AC11): what was drunk over the target, a bar, the
 * quick buttons and "Otra cantidad", the hot-day chip (AC4), and, without a computed target, the
 * user's own (AC3). Works offline from the cache and the write queue (AC8).
 */
export function WaterCard({ profile }: { profile: Profile }) {
  const today = useToday();
  // A new day starts with the panels closed and no undo.
  return <TodayWater key={today} profile={profile} today={today} />;
}

function TodayWater({ profile, today }: { profile: Profile; today: string }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const { query, day, view, pending } = useWaterDayView(today, profile);
  const actions = useWaterActions(today);
  const fmt = useWaterFormat(profile.units);
  const [panel, setPanel] = useState<Panel>('closed');
  const [refused, setRefused] = useState<string | null>(null);
  const [added, setAdded] = useState<WaterEntry | null>(null);
  const c = t.water.card;
  const o = t.water.ownTarget;

  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(null), WATER_UNDO_MS);
    return () => clearTimeout(timer);
  }, [added]);

  const dayLimit = () => {
    const max = fmt.parts(WATER_LIMITS.dayMaxMl);
    return format(t.water.amount.errors.day_limit, { max: max.value, unit: max.unit });
  };

  /** Adds an entry, or answers why not (AC10). */
  const add = (ml: number): string | null => {
    if (!view) return null;
    const result = actions.add(ml, view.totalMl);
    if ('error' in result) return dayLimit();
    setAdded(result.entry);
    return null;
  };
  const quickAdd = (ml: number) => {
    setRefused(add(ml));
    setPanel('closed');
  };

  let body;
  if (!day || !view) {
    body = query.isError ? (
      <View style={styles.gap}>
        <Notice tone="danger" message={c.loadError} />
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void query.refetch()}
          testID="water-retry"
        />
      </View>
    ) : (
      <View style={styles.gap} testID="water-loading">
        {[0, 1].map((i) => (
          <View key={i} style={[styles.skeleton, { backgroundColor: colors.surfaceMuted }]} />
        ))}
      </View>
    );
  } else {
    const total = fmt.parts(view.totalMl);
    const target = view.targetMl === null ? null : fmt.parts(view.targetMl);
    const noTarget = day.target.source === 'none';
    const glass = fmt.entryParts(WATER_LIMITS.glassMl);
    const bottle = fmt.entryParts(WATER_LIMITS.bottleMl);
    body = (
      <>
        <View style={styles.gap}>
          <AppText
            variant="display"
            accessibilityLabel={
              target
                ? format(c.progressA11y, {
                    total: total.value,
                    target: target.value,
                    unit: target.unit,
                  })
                : format(c.drunkA11y, { total: total.value, unit: total.unit })
            }
            testID="water-total"
          >
            {target
              ? format(c.progress, { total: total.value, target: target.value, unit: target.unit })
              : format(c.drunk, { total: total.value, unit: total.unit })}
          </AppText>
          {view.targetMl === null ? null : (
            <View
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={view.targetMl}
              aria-valuenow={Math.min(view.totalMl, view.targetMl)}
              style={[styles.track, { backgroundColor: colors.surfaceMuted }]}
              testID="water-bar"
            >
              <View
                style={[
                  styles.fill,
                  { backgroundColor: colors.primary, width: `${view.fraction * 100}%` },
                ]}
              />
            </View>
          )}
          {view.reached ? (
            <AppText weight="semibold" testID="water-reached">
              ✓ {c.reached}
            </AppText>
          ) : view.leftMl !== null ? (
            <AppText tone="muted" testID="water-left">
              {format(c.left, fmt.parts(view.leftMl))}
            </AppText>
          ) : null}
          {day.target.source === 'custom' ? (
            <AppText variant="caption" tone="muted" testID="water-own-target">
              {o.own}
            </AppText>
          ) : null}
          {view.foodLogMl > 0 ? (
            <AppText variant="caption" tone="muted" testID="water-from-drinks">
              {format(c.fromDrinks, fmt.parts(view.foodLogMl))}
            </AppText>
          ) : null}
        </View>

        {noTarget ? (
          <Notice tone="info" message={o.noTarget} testID="water-no-target">
            <AppText variant="label" weight="regular">
              {day.target.noTargetReason === 'pregnancy' ? o.pregnancy : o.medical}
            </AppText>
            {panel === 'target' ? null : (
              <View style={styles.row}>
                <Button
                  variant="secondary"
                  label={o.set}
                  onPress={() => setPanel('target')}
                  testID="water-set-target"
                />
              </View>
            )}
          </Notice>
        ) : null}
        {panel === 'target' ? (
          <WaterAmountForm
            label={o.field}
            hint={o.hint}
            unitOptions={profile.units === 'imperial' ? ['fl_oz', 'ml'] : ['l', 'ml']}
            limits={{ minMl: WATER_LIMITS.ownTargetMinMl, maxMl: WATER_LIMITS.ownTargetMaxMl }}
            errors={o.errors}
            submitLabel={o.save}
            toMl={waterOwnTargetToMl}
            onSubmit={(ml) => {
              actions.setOwnTarget(ml);
              setPanel('closed');
              return null;
            }}
            onCancel={() => setPanel('closed')}
            testID="water-target-form"
          />
        ) : null}

        {view.caution ? (
          <Notice tone="warning" message={t.water.caution} testID="water-caution" />
        ) : null}

        <View style={styles.row}>
          <Button
            label={c.glass}
            accessibilityLabel={format(c.glassA11y, glass)}
            onPress={() => quickAdd(WATER_LIMITS.glassMl)}
            testID="water-glass"
          />
          <Button
            label={c.bottle}
            accessibilityLabel={format(c.bottleA11y, bottle)}
            onPress={() => quickAdd(WATER_LIMITS.bottleMl)}
            testID="water-bottle"
          />
          {panel === 'amount' ? null : (
            <Button
              variant="secondary"
              label={c.other}
              onPress={() => {
                setPanel('amount');
                setRefused(null);
              }}
              testID="water-other"
            />
          )}
        </View>
        {panel === 'amount' ? (
          <WaterAmountForm
            label={t.water.amount.field}
            unitOptions={waterAmountUnits(profile.units)}
            limits={{ minMl: WATER_LIMITS.entryMinMl, maxMl: WATER_LIMITS.entryMaxMl }}
            errors={t.water.amount.errors}
            submitLabel={t.water.amount.add}
            toMl={waterAmountToMl}
            onSubmit={(ml) => {
              const reason = add(ml);
              if (reason === null) setPanel('closed');
              return reason;
            }}
            onCancel={() => setPanel('closed')}
            testID="water-amount-form"
          />
        ) : null}
        {refused ? <Notice tone="danger" message={refused} testID="water-refused" /> : null}

        {day.target.source === 'computed' ? (
          <ToggleChips
            label={t.water.hotDay}
            showLabel={false}
            options={[{ value: 'hot', label: t.water.hotDay }]}
            selected={day.hotDay ? ['hot'] : []}
            onToggle={() => actions.setHotDay(!day.hotDay)}
            testID="water-hot-day"
          />
        ) : null}

        {added ? (
          <UndoToast
            message={format(c.added, fmt.entryParts(added.ml))}
            onUndo={() => {
              actions.remove(added);
              setAdded(null);
            }}
          />
        ) : null}
      </>
    );
  }

  return (
    <Card
      title={c.title}
      testID="water-card"
      aside={
        query.isFetching && !day ? (
          <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
        ) : pending ? (
          <SyncBadge />
        ) : null
      }
    >
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  skeleton: { height: 48, borderRadius: tokens.radius.md },
  track: { height: 8, borderRadius: tokens.radius.full, overflow: 'hidden' },
  fill: { height: 8, borderRadius: tokens.radius.full },
});
