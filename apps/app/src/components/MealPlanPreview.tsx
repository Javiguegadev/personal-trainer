import type {
  MacroTotals,
  MealPlan,
  MealPlanDay,
  MealPlanMiss,
  MealPlanNote,
  MealPlanSlot,
  MealType,
} from '@pt/contracts';
import {
  formatDecimal,
  formatList,
  formatNumber,
  formatWeekdayLongDay,
  type MealPlanAlternative,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';
import { Screen } from './Screen';

/** The meal whose "Cambiar" is open, with its alternatives (AC7). */
export interface OpenAlternatives {
  date: string;
  mealType: MealType;
  alternatives: readonly MealPlanAlternative[];
}

interface MealPlanPreviewProps {
  plan: MealPlan;
  changing: OpenAlternatives | null;
  onChange: (date: string, mealType: MealType) => void;
  onPickAlternative: (alternative: MealPlanAlternative) => void;
  onCloseAlternatives: () => void;
  onRemove: (date: string, mealType: MealType) => void;
  onAnother: (date: string) => void;
  /** Shown above the buttons (why nothing can be added). */
  notice: string | null;
  /** The AI menu's lines (spec 025 part c): why it is the free menu, "Orientativo", the preference. */
  lines?: ReactNode;
  /** The AI's reason per day (AC10), by date; a day changed on the device has none. */
  reasons?: Readonly<Record<string, string>>;
  onAccept: () => void;
  onBack: () => void;
}

/**
 * The proposed menu (spec 025 AC5, AC7, AC9, AC15, AC16): each day with its meals (dish, version,
 * servings, kcal), "Cambiar" and "Quitar", the totals against the targets and how much a day misses
 * by, and "Otra propuesta"; the notes (an allergy checked by name, a medical condition…) before
 * "Añadir al plan". Nothing is written until that tap.
 */
export function MealPlanPreview({
  plan,
  changing,
  onChange,
  onPickAlternative,
  onCloseAlternatives,
  onRemove,
  onAnother,
  notice,
  lines,
  reasons,
  onAccept,
  onBack,
}: MealPlanPreviewProps) {
  const { t } = useI18n();
  const p = t.mealPlan.preview;
  const nothing = plan.days.every((day) => day.slots.length === 0);
  return (
    <Screen
      testID="meal-plan-preview"
      footer={
        <>
          {notice ? <Notice tone="info" message={notice} testID="meal-plan-notice" /> : null}
          <Button
            label={p.accept}
            onPress={onAccept}
            disabled={nothing}
            testID="meal-plan-accept"
          />
          <Button variant="ghost" label={p.back} onPress={onBack} testID="meal-plan-back" />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {p.title}
      </AppText>
      <AppText tone="muted">{p.intro}</AppText>
      {lines}
      {plan.notes.map((note) => (
        <NoteLine key={noteKey(note)} note={note} />
      ))}
      {plan.days.map((day) => (
        <DayCard
          key={day.localDate}
          day={day}
          reason={reasons?.[day.localDate] ?? null}
          changing={changing?.date === day.localDate ? changing : null}
          onChange={(mealType) => onChange(day.localDate, mealType)}
          onPickAlternative={onPickAlternative}
          onCloseAlternatives={onCloseAlternatives}
          onRemove={(mealType) => onRemove(day.localDate, mealType)}
          onAnother={() => onAnother(day.localDate)}
        />
      ))}
    </Screen>
  );
}

const noteKey = (note: MealPlanNote) =>
  note.kind === 'allergy_by_name'
    ? `${note.kind}-${note.term}`
    : note.kind === 'no_dish'
      ? `${note.kind}-${note.mealType}`
      : note.kind;

/** A note of the plan (AC9, AC15, D4, D5, D12). */
function NoteLine({ note }: { note: MealPlanNote }) {
  const { t, format, locale } = useI18n();
  const n = t.mealPlan.preview.notes;
  const message =
    note.kind === 'allergy_by_name'
      ? format(n.allergy_by_name, { term: note.term })
      : note.kind === 'restrictions_unchecked'
        ? format(n.restrictions_unchecked, { list: formatList(note.terms, locale) })
        : note.kind === 'no_dish'
          ? format(n.no_dish, { meal: t.food.meals[note.mealType] })
          : n[note.kind];
  const warn = note.kind === 'allergy_by_name' || note.kind === 'medical_condition';
  return (
    <Notice
      tone={warn ? 'warning' : 'info'}
      message={message}
      testID={`meal-plan-note-${note.kind}`}
    />
  );
}

function DayCard({
  day,
  reason,
  changing,
  onChange,
  onPickAlternative,
  onCloseAlternatives,
  onRemove,
  onAnother,
}: {
  day: MealPlanDay;
  reason: string | null;
  changing: OpenAlternatives | null;
  onChange: (mealType: MealType) => void;
  onPickAlternative: (alternative: MealPlanAlternative) => void;
  onCloseAlternatives: () => void;
  onRemove: (mealType: MealType) => void;
  onAnother: () => void;
}) {
  const { t, format, locale } = useI18n();
  const p = t.mealPlan.preview;
  const dayName = formatWeekdayLongDay(day.localDate, locale);
  return (
    <Card title={dayName} testID={`meal-plan-day-${day.localDate}`}>
      {reason ? (
        <AppText
          tone="muted"
          accessibilityLabel={format(t.mealPlan.ai.reasonLabel, { reason })}
          testID={`meal-plan-reason-${day.localDate}`}
        >
          {reason}
        </AppText>
      ) : null}
      {day.keptMealTypes.length > 0 ? (
        <AppText tone="muted" testID="meal-plan-kept">
          {format(p.kept, {
            meals: formatList(
              day.keptMealTypes.map((meal) => t.food.meals[meal].toLowerCase()),
              locale,
            ),
          })}
        </AppText>
      ) : null}
      {day.slots.length === 0 ? (
        <AppText tone="muted">{p.emptyDay}</AppText>
      ) : (
        day.slots.map((slot) => (
          <Fragment key={slot.mealType}>
            <SlotRow
              slot={slot}
              changing={changing?.mealType === slot.mealType}
              onChange={() => onChange(slot.mealType)}
              onRemove={() => onRemove(slot.mealType)}
            />
            {changing?.mealType === slot.mealType ? (
              <Alternatives
                mealType={slot.mealType}
                alternatives={changing.alternatives}
                onPick={onPickAlternative}
                onClose={onCloseAlternatives}
              />
            ) : null}
          </Fragment>
        ))
      )}
      <Totals totals={day.totals} targets={day.targets} misses={day.misses} />
      {day.slots.length > 0 ? (
        <Button
          variant="secondary"
          label={p.another}
          accessibilityLabel={format(p.anotherLabel, { day: dayName })}
          onPress={onAnother}
          testID={`meal-plan-another-${day.localDate}`}
        />
      ) : null}
    </Card>
  );
}

/** "1 ración", "1,25 raciones". */
function useServingsText(): (servings: number) => string {
  const { t, format, locale } = useI18n();
  const p = t.mealPlan.preview;
  return (servings) =>
    servings === 1
      ? p.servingsOne
      : format(p.servingsOther, { count: formatDecimal(servings, locale, 2) });
}

function SlotRow({
  slot,
  changing,
  onChange,
  onRemove,
}: {
  slot: MealPlanSlot;
  changing: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const p = t.mealPlan.preview;
  const servingsText = useServingsText();
  const servings = servingsText(slot.servings);
  const { dishId, variant } = slot;
  return (
    <View
      style={[styles.slot, { borderTopColor: colors.border }]}
      testID={`meal-plan-slot-${slot.mealType}`}
    >
      <AppText variant="label" tone="muted">
        {t.food.meals[slot.mealType]}
      </AppText>
      {dishId ? (
        <Pressable
          role="link"
          accessibilityLabel={`${slot.label}. ${p.openDish}`}
          onPress={() =>
            router.push({
              pathname: '/food/dishes/[id]',
              params: { id: dishId, mode: 'view', ...(variant ? { variant } : {}) },
            })
          }
          testID={`meal-plan-dish-${slot.mealType}`}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <AppText weight="bold" tone="primary">
            {slot.label}
          </AppText>
        </Pressable>
      ) : (
        <AppText weight="bold">{slot.label}</AppText>
      )}
      <AppText tone="muted" testID={`meal-plan-slot-${slot.mealType}-amount`}>
        {format(p.slotKcal, {
          servings,
          kcal: formatNumber(Math.round(slot.nutrients.kcal), locale),
        })}
      </AppText>
      <View style={styles.slotActions}>
        <Button
          variant="secondary"
          label={p.change}
          accessibilityLabel={format(p.changeLabel, { dish: slot.label })}
          onPress={onChange}
          disabled={changing}
          testID={`meal-plan-change-${slot.mealType}`}
        />
        <Button
          variant="ghost"
          label={p.remove}
          accessibilityLabel={format(p.removeLabel, { dish: slot.label })}
          onPress={onRemove}
          testID={`meal-plan-remove-${slot.mealType}`}
        />
      </View>
    </View>
  );
}

/** "Cambiar" (AC7): up to three other dishes, those that keep the day within tolerance first. */
function Alternatives({
  mealType,
  alternatives,
  onPick,
  onClose,
}: {
  mealType: MealType;
  alternatives: readonly MealPlanAlternative[];
  onPick: (alternative: MealPlanAlternative) => void;
  onClose: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const p = t.mealPlan.preview;
  const servingsText = useServingsText();
  return (
    <View
      style={[styles.alternatives, { borderColor: colors.border }]}
      testID="meal-plan-alternatives"
    >
      <AppText variant="label" accessibilityRole="header">
        {format(p.alternatives, { meal: t.food.meals[mealType].toLowerCase() })}
      </AppText>
      {alternatives.length === 0 ? (
        <AppText tone="muted">{p.noAlternatives}</AppText>
      ) : (
        alternatives.map((alternative, index) => {
          const { slot } = alternative;
          const amount = format(p.slotKcal, {
            servings: servingsText(slot.servings),
            kcal: formatNumber(Math.round(slot.nutrients.kcal), locale),
          });
          const misses = alternative.day.misses.length > 0;
          return (
            <Pressable
              key={slot.foodId}
              role="button"
              accessibilityLabel={[slot.label, amount, misses ? p.alternativeMisses : null]
                .filter(Boolean)
                .join('. ')}
              onPress={() => onPick(alternative)}
              testID={`meal-plan-alternative-${index}`}
              style={({ pressed }) => [
                styles.alternative,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <AppText weight="bold">{slot.label}</AppText>
              <AppText variant="caption" tone="muted">
                {amount}
              </AppText>
              {misses ? (
                <AppText variant="caption" tone="warning">
                  {p.alternativeMisses}
                </AppText>
              ) : null}
            </Pressable>
          );
        })
      )}
      <Button
        variant="ghost"
        label={p.closeAlternatives}
        onPress={onClose}
        testID="meal-plan-alternatives-close"
      />
    </View>
  );
}

/** The day's totals against its targets, then what it misses by, or that it is within (AC5). */
function Totals({
  totals,
  targets,
  misses,
}: {
  totals: MacroTotals;
  targets: MacroTotals;
  misses: readonly MealPlanMiss[];
}) {
  const { t, format, locale } = useI18n();
  const p = t.mealPlan.preview;
  const n = (value: number) => formatNumber(Math.round(value), locale);
  const rows = [
    {
      key: 'kcal',
      label: t.targets.kcal,
      text: format(p.kcalOf, { value: n(totals.kcal), target: n(targets.kcal) }),
    },
    {
      key: 'protein',
      label: t.targets.protein,
      text: format(p.gramsOf, { value: n(totals.proteinG), target: n(targets.proteinG) }),
    },
    {
      key: 'carbs',
      label: t.targets.carbs,
      text: format(p.gramsOf, { value: n(totals.carbsG), target: n(targets.carbsG) }),
    },
    {
      key: 'fat',
      label: t.targets.fat,
      text: format(p.gramsOf, { value: n(totals.fatG), target: n(targets.fatG) }),
    },
  ];
  return (
    <View style={styles.totals} testID="meal-plan-totals">
      <AppText variant="label" accessibilityRole="header">
        {p.totals}
      </AppText>
      {rows.map((row) => (
        <View key={row.key} style={styles.totalRow} testID={`meal-plan-total-${row.key}`}>
          <AppText tone="muted">{row.label}</AppText>
          <AppText>{row.text}</AppText>
        </View>
      ))}
      {misses.length === 0 ? (
        <AppText tone="success" testID="meal-plan-within">
          {`✓ ${p.withinTolerance}`}
        </AppText>
      ) : (
        misses.map((miss) => (
          <AppText key={miss.nutrient} tone="warning" testID={`meal-plan-miss-${miss.nutrient}`}>
            {format(p.miss[miss.nutrient][miss.by < 0 ? 'short' : 'over'], {
              value: n(Math.abs(miss.by)),
            })}
          </AppText>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: tokens.space.sm, gap: 2 },
  slotActions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  alternatives: {
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    padding: tokens.space.sm,
    gap: tokens.space.sm,
  },
  alternative: {
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    padding: tokens.space.sm,
    minHeight: tokens.layout.minTouchTarget,
    gap: 2,
  },
  totals: { gap: 2 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space.sm },
});
