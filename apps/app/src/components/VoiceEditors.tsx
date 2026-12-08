import {
  MEAL_TYPES,
  WORKOUT_LIMITS,
  type Food,
  type MealType,
  type Portion,
  type Units,
  type VoiceOperation,
} from '@pt/contracts';
import {
  editVoiceMealChange,
  editVoiceWorkoutChange,
  initialPortion,
  voiceChangeDays,
  voiceMealChangePortion,
  type VoiceEditResult,
} from '@pt/core';
import type { Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { useVoiceText } from '@/hooks/useVoiceText';
import { useFavouriteFoods, useSetFavouriteFood } from '@/lib/api';
import { editVoiceMealRow, replaceVoiceRow, type VoiceSummary } from '@/lib/voiceDraft';
import { AppText } from './AppText';
import { Button } from './Button';
import { ChoiceGroup } from './ChoiceGroup';
import { DaySelector } from './DaySelector';
import { Notice } from './Notice';
import { PortionSheet } from './PortionSheet';
import { Screen } from './Screen';
import { TextField } from './TextField';

type Failure = Extract<VoiceEditResult<unknown>, { ok: false }>['reason'];

/** The screen a line's "Editar" opens over the sheet (D9): its editor in a voice mode; null for those in the sheet. */
export function voiceEditorHref(op: VoiceOperation, key: string): Href | null {
  switch (op.kind) {
    case 'create_recipe':
      return { pathname: '/food/recipe', params: { voice: key } };
    case 'log_activity':
      return { pathname: '/training/activity', params: { voice: key } };
    case 'log_workout':
      return { pathname: '/training/session', params: { slot: 'voice', voice: key } };
    case 'edit_routine':
      return { pathname: '/training/routine', params: { voice: key } };
    case 'edit_week':
      return { pathname: '/settings/week', params: { voice: key } };
    case 'plan_workout':
    case 'plan_activity':
    case 'edit_planned_workout':
      return { pathname: '/plan/workout', params: { voice: key } };
    default:
      return null;
  }
}

/**
 * The editor of the line "Editar" was tapped on (D9), shown in place of the voice sheet (`fallback`),
 * which comes back when the line has no editor here (it left the summary).
 */
export function VoiceLineEditor({
  summary,
  target,
  today,
  units,
  hideNumbers,
  showNumbers,
  onClose,
  fallback,
}: {
  summary: VoiceSummary;
  target: { key: string; index: number | null };
  today: string;
  units: Units;
  hideNumbers: boolean;
  /** The portion sheet's kcal and macros (spec 005 AC18). */
  showNumbers: boolean;
  onClose: () => void;
  fallback: ReactNode;
}) {
  const text = useVoiceText({ today, units, hideNumbers });
  const op = summary.rows.find((row) => row.key === target.key)?.op;
  if (!op) return fallback;
  const { key, index } = target;
  switch (op.kind) {
    case 'log_meal_items':
    case 'plan_meal_items': {
      const item = index === null ? undefined : op.items[index];
      if (!item || index === null) return fallback;
      return (
        <VoiceFoodEditor
          food={item.food}
          initial={item.portion}
          mealType={op.mealType}
          showNumbers={showNumbers}
          onDone={(portion, mealType) => editVoiceMealRow(key, index, portion, mealType)}
          onCancel={onClose}
        />
      );
    }
    case 'edit_meal_item':
    case 'edit_planned_meal': {
      const { food } = op;
      if (!food) return fallback;
      return (
        <VoiceFoodEditor
          food={food}
          initial={initialPortion(food, voiceMealChangePortion(op))}
          mealType={op.after.mealType}
          showNumbers={showNumbers}
          onDone={(portion, mealType) => {
            const edited = editVoiceMealChange(op, { portion, mealType });
            if (edited.ok) replaceVoiceRow(key, edited.value);
            return edited;
          }}
          onCancel={onClose}
        />
      );
    }
    case 'edit_workout':
    case 'edit_activity': {
      const shown = text.operation(op);
      return (
        <VoiceWorkoutChangeEditor
          op={op}
          name={shown.line?.text ?? shown.title}
          today={today}
          onDone={(after) => {
            const edited = editVoiceWorkoutChange(op, after, today);
            if (edited.ok) replaceVoiceRow(key, edited.value);
            return edited;
          }}
          onCancel={onClose}
        />
      );
    }
    default:
      return fallback;
  }
}

/**
 * "Editar" on a food of a command (spec 021 AC15, D9): the portion sheet of the add screen, inside the
 * voice sheet, with the meal under it. "Listo" puts the food back into the summary; nothing is saved
 * until "Confirmar".
 */
export function VoiceFoodEditor({
  food,
  initial,
  mealType,
  showNumbers,
  onDone,
  onCancel,
}: {
  food: Food;
  initial: Portion;
  mealType: MealType;
  showNumbers: boolean;
  /** Applies the edit to the summary, or says why it cannot. */
  onDone: (portion: Portion, mealType: MealType) => VoiceEditResult<unknown>;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  const favourites = useFavouriteFoods(locale);
  const setFavourite = useSetFavouriteFood();
  const [meal, setMeal] = useState(mealType);
  const [failure, setFailure] = useState<Failure | null>(null);
  const favourite = favourites.data?.some((f) => f.id === food.id) ?? false;
  return (
    <PortionSheet
      food={food}
      initial={initial}
      favourite={favourite}
      onToggleFavourite={() => setFavourite.mutate({ food, favourite: !favourite, locale })}
      showNumbers={showNumbers}
      submitLabel={t.voice.command.editor.done}
      onSubmit={(portion) => {
        const result = onDone(portion, meal);
        if (result.ok) onCancel();
        else setFailure(result.reason);
      }}
      onCancel={onCancel}
      testID="voice-food-editor"
    >
      <ChoiceGroup
        label={t.food.item.meal}
        options={MEAL_TYPES.map((value) => ({ value, label: t.food.meals[value] }))}
        value={meal}
        onChange={(value) => {
          setMeal(value);
          setFailure(null);
        }}
        testID="voice-editor-meal"
      />
      <EditFailure failure={failure} />
    </PortionSheet>
  );
}

const MINUTE_CHIPS = ['30', '45', '60', '90'] as const;
const RPE = Array.from({ length: WORKOUT_LIMITS.rpeMax }, (_, i) => String(i + 1));

type WorkoutChange = Extract<VoiceOperation, { kind: 'edit_workout' | 'edit_activity' }>;

/**
 * "Editar" on a change of a logged session (D24): the day, the minutes and the effort, the only
 * values such a change carries, with the fields of the activity sheet.
 */
export function VoiceWorkoutChangeEditor({
  op,
  name,
  today,
  onDone,
  onCancel,
}: {
  op: WorkoutChange;
  name: string;
  today: string;
  onDone: (after: WorkoutChange['after']) => VoiceEditResult<unknown>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const a = t.training.activity;
  const [day, setDay] = useState(op.after.localDate);
  const [minutesText, setMinutesText] = useState(String(op.after.minutes));
  const [rpe, setRpe] = useState<string | null>(
    op.after.sessionRpe === null ? null : String(op.after.sessionRpe),
  );
  const [failure, setFailure] = useState<Failure | null>(null);
  const minutes = Number(minutesText);
  const minutesValid =
    minutesText.trim() !== '' &&
    Number.isInteger(minutes) &&
    minutes >= WORKOUT_LIMITS.activityMinutesMin &&
    minutes <= WORKOUT_LIMITS.minutesMax;

  const done = () => {
    if (!minutesValid) {
      setFailure('out_of_range');
      return;
    }
    const result = onDone({
      localDate: day,
      minutes,
      sessionRpe: rpe === null ? null : Number(rpe),
    });
    if (result.ok) onCancel();
    else setFailure(result.reason);
  };
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setFailure(null);
    };

  return (
    <Screen
      testID="voice-workout-editor"
      footer={
        <>
          <Button label={t.voice.command.editor.done} onPress={done} testID="voice-editor-done" />
          <Button
            variant="ghost"
            label={a.cancel}
            onPress={onCancel}
            testID="voice-editor-cancel"
          />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {name}
      </AppText>
      <DaySelector
        label={a.day}
        days={voiceChangeDays(today)}
        today={today}
        value={day}
        onChange={change(setDay)}
        layout="scroll"
        testID="voice-editor-day"
      />
      <ChoiceGroup
        label={a.minutes}
        options={MINUTE_CHIPS.map((value) => ({ value, label: value }))}
        value={MINUTE_CHIPS.find((m) => m === minutesText) ?? null}
        onChange={change(setMinutesText)}
        testID="voice-editor-minutes"
      />
      <TextField
        label={a.minutesField}
        value={minutesText}
        onChangeText={change(setMinutesText)}
        keyboardType="number-pad"
        error={failure === 'out_of_range' && !minutesValid ? a.minutesError : null}
        testID="voice-editor-minutes-field"
      />
      <ChoiceGroup
        label={t.training.finish.rpe}
        hint={t.training.finish.rpeHint}
        options={RPE.map((value) => ({ value, label: value }))}
        value={rpe}
        onChange={(value) => change(setRpe)(value === rpe ? null : value)}
        testID="voice-editor-rpe"
      />
      {failure === 'out_of_range' && !minutesValid ? null : <EditFailure failure={failure} />}
    </Screen>
  );
}

/** An editor opened over the sheet without its summary (the sheet was closed, or the page reloaded). */
export function VoiceEditorGone({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Screen testID="voice-editor-gone">
      <Notice tone="info" message={t.voice.command.editor.gone} />
      <Button variant="secondary" label={t.food.portion.cancel} onPress={onClose} />
    </Screen>
  );
}

/** Why "Listo" did not apply: the item left as it was, or a value out of range. */
export function EditFailure({ failure }: { failure: Failure | null }) {
  const { t } = useI18n();
  if (failure === null) return null;
  const e = t.voice.command.editor;
  return (
    <Notice
      tone="warning"
      message={
        failure === 'nothing_to_change' ? e.unchanged : t.voice.command.summary.dropReasons[failure]
      }
      testID={`voice-editor-${failure}`}
    />
  );
}
