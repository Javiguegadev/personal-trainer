import {
  MEAL_PLAN_AI_LIMITS,
  MEAL_PLAN_LIMITS,
  MEAL_PLAN_MEALS,
  MEALS_PER_DAY,
  MealsPerDaySchema,
  PREP_MINUTES_OPTIONS,
  type DietaryPrefs,
  type MealsPerDay,
} from '@pt/contracts';
import {
  formatList,
  togglePlanDay,
  type MealPlanDayChoices,
  type MealPlanDayOption,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { ChoiceGroup } from './ChoiceGroup';
import { useDayLabel } from './DaySelector';
import { Screen } from './Screen';
import { TextField } from './TextField';

/** The longest preparation per meal; null is "any". */
export type MaxPrepMinutes = (typeof PREP_MINUTES_OPTIONS)[number] | null;

/** What the form holds; the request's days come from `mealPlanDays`. */
export interface MealPlanFormValues {
  option: MealPlanDayOption;
  picked: readonly string[];
  mealsPerDay: MealsPerDay;
  maxPrepMinutes: MaxPrepMinutes;
  useOwnRecipes: boolean;
  /** For the AI menu (spec 025 AC10): "cenas rápidas entre semana"; empty: none. */
  preference: string;
}

/** The AI menu on the user's plan (spec 025 part c): what is left of today's. */
export interface MealPlanFormAi {
  remaining: number;
}

const ANY = 'any';

interface MealPlanFormProps {
  values: MealPlanFormValues;
  onChange: (values: MealPlanFormValues) => void;
  choices: MealPlanDayChoices;
  today: string;
  /** Null when the profile has none: the plan uses no filter but the dishes' own. */
  prefs: DietaryPrefs | null;
  /** Null when the plan's menus are the free ones (`mealPlanMode` `core`). */
  ai: MealPlanFormAi | null;
  /** The days the request would take now: "Proponer" needs at least one. */
  dayCount: number;
  /** Why "Proponer" cannot run yet (loading, offline, an error): shown above the buttons. */
  status: ReactNode;
  canSubmit: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}

/**
 * The "Proponer menú" form (spec 025 AC4): the days (the rest of this week, next week, or days picked
 * from the plan horizon), the meals a day, the time per meal and the user's recipes, with the
 * profile's diet and allergies read-only and a link to change them. Taps only.
 */
export function MealPlanForm({
  values,
  onChange,
  choices,
  today,
  prefs,
  ai,
  dayCount,
  status,
  canSubmit,
  onSubmit,
  onCancel,
}: MealPlanFormProps) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const f = t.mealPlan.form;
  const set = (patch: Partial<MealPlanFormValues>) => onChange({ ...values, ...patch });
  const max = String(MEAL_PLAN_LIMITS.daysMax);
  const list = (items: readonly string[]) => formatList(items, locale);
  const mealNames = (count: MealsPerDay) =>
    list(MEAL_PLAN_MEALS[count].map((meal) => t.food.meals[meal].toLowerCase()));

  return (
    <Screen
      testID="meal-plan-form"
      footer={
        <>
          {status}
          <Button
            label={ai && ai.remaining > 0 ? t.mealPlan.ai.submit : f.submit}
            onPress={onSubmit}
            disabled={!canSubmit || dayCount === 0}
            testID="meal-plan-submit"
          />
          <Button variant="ghost" label={f.cancel} onPress={onCancel} testID="meal-plan-cancel" />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {f.title}
      </AppText>
      <AppText tone="muted">{f.intro}</AppText>

      <ChoiceGroup<MealPlanDayOption>
        label={f.days}
        options={(['rest_of_week', 'next_week', 'pick'] as const).map((value) => ({
          value,
          label: f.dayOptions[value],
        }))}
        value={values.option}
        onChange={(option) => set({ option })}
        testID="meal-plan-days"
      />
      {values.option === 'pick' ? (
        <DayPicker
          days={choices.pickable}
          picked={values.picked}
          today={today}
          onToggle={(day) => set({ picked: togglePlanDay(values.picked, day) })}
        />
      ) : null}
      {dayCount === 0 ? (
        <AppText tone="danger" testID="meal-plan-no-days">
          {f.noDays}
        </AppText>
      ) : (
        <AppText variant="caption" tone="muted" testID="meal-plan-picked">
          {format(f.picked, { count: String(dayCount), max })}
        </AppText>
      )}

      <ChoiceGroup
        label={f.meals}
        options={MEALS_PER_DAY.map((count) => ({
          value: String(count),
          label: format(f.mealsOption, { count: String(count) }),
          description: mealNames(count),
        }))}
        value={String(values.mealsPerDay)}
        onChange={(value) => {
          const parsed = MealsPerDaySchema.safeParse(Number(value));
          if (parsed.success) set({ mealsPerDay: parsed.data });
        }}
        layout="list"
        testID="meal-plan-meals"
      />

      <ChoiceGroup
        label={f.time}
        options={[
          { value: ANY, label: f.anyTime },
          ...PREP_MINUTES_OPTIONS.map((minutes) => ({
            value: String(minutes),
            label: format(f.upTo, { minutes: String(minutes) }),
          })),
        ]}
        value={values.maxPrepMinutes === null ? ANY : String(values.maxPrepMinutes)}
        onChange={(value) =>
          set({
            maxPrepMinutes:
              value === ANY
                ? null
                : (PREP_MINUTES_OPTIONS.find((m) => String(m) === value) ?? null),
          })
        }
        testID="meal-plan-time"
      />

      <Checkbox
        label={f.ownRecipes}
        checked={values.useOwnRecipes}
        onChange={(useOwnRecipes) => set({ useOwnRecipes })}
        testID="meal-plan-own-recipes"
      />

      {ai ? (
        <AiSection
          remaining={ai.remaining}
          preference={values.preference}
          onPreference={(preference) => set({ preference })}
        />
      ) : null}

      <View style={styles.profile} testID="meal-plan-profile">
        <AppText variant="label" accessibilityRole="header">
          {f.profile}
        </AppText>
        <AppText testID="meal-plan-diet">
          {format(f.diet, {
            diet: t.onboarding.form.dietOptions[prefs?.dietType ?? 'omnivore'],
          })}
        </AppText>
        <AppText testID="meal-plan-allergies">
          {prefs && prefs.allergies.length > 0
            ? format(f.allergies, { list: list(prefs.allergies) })
            : f.noAllergies}
        </AppText>
        {prefs && prefs.dislikes.length > 0 ? (
          <AppText tone="muted">{format(f.dislikes, { list: list(prefs.dislikes) })}</AppText>
        ) : null}
        <View style={styles.link}>
          <Button
            variant="ghost"
            label={`${f.changeProfile} ›`}
            onPress={() => router.push('/settings/profile')}
            testID="meal-plan-change-profile"
          />
        </View>
      </View>
    </Screen>
  );
}

/**
 * The AI menu's part of the form (spec 025 AC10): an optional preference text and what is left of
 * today's AI menus; with none left, the line that the menu will be the free one (AC12).
 */
function AiSection({
  remaining,
  preference,
  onPreference,
}: {
  remaining: number;
  preference: string;
  onPreference: (preference: string) => void;
}) {
  const { t, format } = useI18n();
  const a = t.mealPlan.ai;
  const max = MEAL_PLAN_AI_LIMITS.preferenceMax;
  return (
    <View style={styles.ai} testID="meal-plan-ai">
      <AppText variant="label" accessibilityRole="header">
        {a.section}
      </AppText>
      {remaining === 0 ? (
        <AppText tone="muted" testID="meal-plan-ai-none-left">
          {a.noneLeft}
        </AppText>
      ) : (
        <>
          <AppText tone="muted">{a.sectionIntro}</AppText>
          <TextField
            label={a.preference}
            placeholder={a.preferencePlaceholder}
            value={preference}
            onChangeText={onPreference}
            maxLength={max}
            multiline
            hint={format(a.preferenceCount, {
              count: String(preference.length),
              max: String(max),
            })}
            testID="meal-plan-preference"
          />
          <AppText variant="caption" tone="muted" testID="meal-plan-ai-remaining">
            {remaining === 1
              ? a.remainingOne
              : format(a.remainingOther, { count: String(remaining) })}
          </AppText>
        </>
      )}
    </View>
  );
}

/** Days of the plan horizon as toggles that wrap; at most `daysMax` (AC4), the rest then disabled. */
function DayPicker({
  days,
  picked,
  today,
  onToggle,
}: {
  days: readonly string[];
  picked: readonly string[];
  today: string;
  onToggle: (day: string) => void;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const dayLabel = useDayLabel(today);
  const full = picked.length >= MEAL_PLAN_LIMITS.daysMax;
  return (
    <View style={styles.picker} testID="meal-plan-pick">
      <AppText variant="label" weight="regular" tone="muted">
        {format(t.mealPlan.form.pickDays, { max: String(MEAL_PLAN_LIMITS.daysMax) })}
      </AppText>
      <View style={styles.days}>
        {days.map((day) => {
          const selected = picked.includes(day);
          const disabled = full && !selected;
          return (
            <Pressable
              key={day}
              role="checkbox"
              aria-checked={selected}
              aria-disabled={disabled}
              disabled={disabled}
              onPress={() => onToggle(day)}
              testID={`meal-plan-pick-${day}`}
              style={({ pressed }) => [
                styles.day,
                {
                  backgroundColor: selected ? colors.surfaceMuted : colors.surface,
                  borderColor: selected ? colors.primary : colors.border,
                  opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
                },
              ]}
            >
              <AppText weight={selected ? 'bold' : 'regular'}>
                {selected ? `✓ ${dayLabel(day)}` : dayLabel(day)}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  profile: { gap: tokens.space.xs },
  ai: { gap: tokens.space.sm },
  link: { alignSelf: 'flex-start' },
  picker: { gap: tokens.space.sm },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  day: {
    minHeight: tokens.layout.minTouchTarget,
    minWidth: 88,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderRadius: tokens.radius.md,
    paddingHorizontal: tokens.space.sm,
  },
});
