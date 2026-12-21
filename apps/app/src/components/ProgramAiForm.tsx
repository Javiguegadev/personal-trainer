import {
  PROGRAM_AI_LIMITS,
  type EquipmentAccess,
  type TrainingExperience,
  type TrainingFocus,
} from '@pt/contracts';
import { formatMinuteOfDay, type Gym } from '@pt/core';
import { tokens } from '@pt/ui';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { ChoiceGroup } from './ChoiceGroup';
import { Screen } from './Screen';
import { TextField } from './TextField';
import type { WeekdayKey } from './WeekdayChips';

const EXPERIENCES: readonly TrainingExperience[] = ['beginner', 'intermediate', 'advanced'];
const EQUIPMENT: readonly EquipmentAccess[] = ['full_gym', 'home_dumbbells', 'bodyweight'];

export interface ProgramAiFormValues {
  experience: TrainingExperience | null;
  equipment: EquipmentAccess | null;
  preference: string;
}

/**
 * The AI program's form (spec 030 AC2, AC3): the focus, the experience and the equipment (prefilled,
 * stored as the wizard does), the gym days of the typical week with "Cambiar", the injury screen when
 * the profile declares one, the optional preference with its count, what is left today and "Crear con
 * IA". With no AI program left today it offers the starter routine instead.
 */
export function ProgramAiForm({
  values,
  onChange,
  focus,
  gym,
  injury,
  remaining,
  status,
  canSubmit,
  onSubmit,
  onCancel,
  onChangeWeek,
  onChangeFocus,
  onStarter,
}: {
  values: ProgramAiFormValues;
  onChange: (values: ProgramAiFormValues) => void;
  focus: TrainingFocus;
  gym: Gym;
  /** The injury screen, when the profile declares an injury. */
  injury: ReactNode;
  /** The AI programs left today. */
  remaining: number;
  /** A loading line, an offline or error notice, or the form's notice. */
  status: ReactNode;
  canSubmit: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  onChangeWeek: () => void;
  onChangeFocus: () => void;
  onStarter: () => void;
}) {
  const { t, format, locale } = useI18n();
  const a = t.programAi;
  const w = t.routine.wizard;
  const max = PROGRAM_AI_LIMITS.preferenceMax;
  const noneLeft = remaining === 0;

  return (
    <Screen
      testID="program-ai-form"
      footer={
        <>
          {noneLeft ? (
            <Button label={a.starter} onPress={onStarter} testID="program-ai-starter" />
          ) : (
            <Button
              label={a.submit}
              disabled={!canSubmit}
              onPress={onSubmit}
              testID="program-ai-submit"
            />
          )}
          <Button variant="ghost" label={a.cancel} onPress={onCancel} testID="program-ai-cancel" />
        </>
      }
    >
      <View>
        <AppText variant="title" accessibilityRole="header">
          {a.title}
        </AppText>
        <AppText tone="muted">{a.intro}</AppText>
      </View>
      <View style={styles.row}>
        <AppText weight="bold" style={styles.flex} testID="program-ai-focus">
          {format(a.focus, { focus: t.onboarding.form.focusOptions[focus] })}
        </AppText>
        <Button
          variant="ghost"
          label={a.changeWeek}
          onPress={onChangeFocus}
          testID="program-ai-change-focus"
        />
      </View>
      <ChoiceGroup
        label={a.experience}
        options={EXPERIENCES.map((value) => ({ value, label: w.experiences[value] }))}
        value={values.experience}
        onChange={(experience) => onChange({ ...values, experience })}
        testID="program-ai-experience"
      />
      <ChoiceGroup
        label={a.equipment}
        options={EQUIPMENT.map((value) => ({ value, label: w.equipments[value] }))}
        value={values.equipment}
        onChange={(equipment) => onChange({ ...values, equipment })}
        testID="program-ai-equipment"
      />
      <Card title={a.days} testID="program-ai-days">
        {gym.days.map((day) => (
          <AppText key={day.weekday} testID={`program-ai-day-${day.weekday}`}>
            {day.startMinute === null
              ? format(a.dayLine, {
                  day: a.weekday[day.weekday as WeekdayKey],
                  minutes: day.minutes,
                })
              : format(a.dayLineTime, {
                  day: a.weekday[day.weekday as WeekdayKey],
                  time: formatMinuteOfDay(day.startMinute, locale),
                  minutes: day.minutes,
                })}
          </AppText>
        ))}
        {gym.chooseDays > 0 ? (
          <AppText testID="program-ai-choose-days">
            {format(
              gym.days.length === 0
                ? gym.chooseDays === 1
                  ? a.chooseOnlyOne
                  : a.chooseOnlyOther
                : gym.chooseDays === 1
                  ? a.chooseOne
                  : a.chooseOther,
              { count: gym.chooseDays, minutes: gym.chooseMinutes ?? 0 },
            )}
          </AppText>
        ) : null}
        <Button
          variant="ghost"
          label={a.changeWeek}
          onPress={onChangeWeek}
          testID="program-ai-change-week"
        />
      </Card>
      {injury}
      {noneLeft ? (
        <AppText tone="muted" testID="program-ai-none-left">
          {a.noneLeft}
        </AppText>
      ) : (
        <>
          <TextField
            label={a.preference}
            placeholder={a.preferencePlaceholder}
            value={values.preference}
            onChangeText={(preference) => onChange({ ...values, preference })}
            maxLength={max}
            multiline
            hint={format(a.preferenceCount, {
              count: String(values.preference.length),
              max: String(max),
            })}
            testID="program-ai-preference"
          />
          <AppText variant="caption" tone="muted" testID="program-ai-remaining">
            {remaining === 1 ? a.remainingOne : format(a.remainingOther, { count: remaining })}
          </AppText>
        </>
      )}
      {status}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  flex: { flex: 1 },
});
