import { isApiError } from '@pt/api-client';
import {
  COMMUNITY_LIMITS,
  MEAL_TYPES,
  NotPublishableReasonSchema,
  type DeclaredDiet,
  type MealType,
  type Publication,
} from '@pt/contracts';
import { parsePublicationForm, type PublicationFormField } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useAlias, usePublishRecipe, useSetAlias } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { ChoiceGroup } from './ChoiceGroup';
import { Notice } from './Notice';
import { Screen } from './Screen';
import { TextField } from './TextField';
import { ToggleChips } from './ToggleChips';

/** The meals a recipe can suit ("Otros" is where the log puts what has no meal). */
const MEALS = MEAL_TYPES.filter((meal) => meal !== 'other');

type Diet = DeclaredDiet | 'none';
type Errors = Partial<Record<PublicationFormField | 'diet', string>>;

interface PublishRecipeSheetProps {
  recipeId: string;
  /** The labels of the stored recipe's ingredients, to name the one whose name is refused. */
  ingredientLabels: readonly string[];
  /** The publication being changed, or null to publish (a withdrawn recipe starts empty). */
  publication: Publication | null;
  /** Published (first time or again: `changed` false) or its texts changed, as the API answered. */
  onDone: (publication: Publication | null, changed: boolean) => void;
  onCancel: () => void;
}

/**
 * "Publicar en la comunidad" (spec 026 AC1, AC2, AC4, D1): the alias when the user has none, the
 * optional description, steps, meals, declared diet and time, and what others will see. The fields are
 * screened on the device as the API screens them; the API's refusals land on the field they name.
 * Needs a connection.
 */
export function PublishRecipeSheet({
  recipeId,
  ingredientLabels,
  publication,
  onDone,
  onCancel,
}: PublishRecipeSheetProps) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const online = useOnline();
  const alias = useAlias();
  const setAlias = useSetAlias();
  const publish = usePublishRecipe();
  const c = t.community;
  const s = c.sheet;
  const textProblems: Record<string, string> = c.textProblems;

  const [aliasText, setAliasText] = useState('');
  const [description, setDescription] = useState(publication?.description ?? '');
  const [steps, setSteps] = useState(publication?.steps ?? '');
  const [mealTypes, setMealTypes] = useState<readonly MealType[]>(publication?.mealTypes ?? []);
  const [diet, setDiet] = useState<Diet>(publication?.declaredDiet ?? 'none');
  const [prepText, setPrepText] = useState(
    publication?.prepMinutes != null ? String(publication.prepMinutes) : '',
  );
  const [errors, setErrors] = useState<Errors>({});
  /** A refusal that names no field of the sheet: the recipe's name, an ingredient, the day's limit. */
  const [general, setGeneral] = useState<string | null>(null);

  const needsAlias = alias.data?.alias === null;
  const busy = setAlias.isPending || publish.isPending;
  const editing = publication !== null && publication.status !== 'removed';

  const changed = () => {
    setErrors({});
    setGeneral(null);
  };

  const problemText = (code: string | undefined) =>
    (code ? textProblems[code] : undefined) ?? t.errors.text_rejected;

  /** The API's 400 `text_rejected`: its fields are the sheet's, the recipe's name or an ingredient. */
  const showTextRejected = (fields: Readonly<Record<string, string>>) => {
    const found: Errors = {};
    const others: string[] = [];
    for (const [field, code] of Object.entries(fields)) {
      if (field === 'alias' || field === 'description' || field === 'steps') {
        found[field] = problemText(code);
      } else if (field === 'name') {
        others.push(format(s.nameProblem, { problem: problemText(code) }));
      } else if (field.startsWith('ingredients.')) {
        const label = ingredientLabels[Number(field.slice('ingredients.'.length))] ?? '';
        others.push(format(s.ingredientProblem, { ingredient: label, problem: problemText(code) }));
      }
    }
    setErrors(found);
    setGeneral(others.length > 0 ? others.join('\n') : null);
    if (Object.keys(found).length === 0 && others.length === 0) setGeneral(t.errors.text_rejected);
  };

  const submit = async () => {
    const parsed = parsePublicationForm({
      alias: needsAlias ? aliasText : null,
      description,
      steps,
      mealTypes,
      declaredDiet: diet === 'none' ? null : diet,
      prepMinutes: prepText,
    });
    if (!parsed.ok) {
      const found: Errors = {};
      for (const [field, code] of Object.entries(parsed.errors) as [
        PublicationFormField,
        string,
      ][]) {
        found[field] =
          code === 'alias_format'
            ? s.aliasFormat
            : code === 'prep_minutes'
              ? s.prepMinutesError
              : problemText(code);
      }
      setGeneral(null);
      return setErrors(found);
    }

    if (parsed.alias !== null) {
      try {
        await setAlias.mutateAsync(parsed.alias);
      } catch (error) {
        if (isApiError(error, 'text_rejected')) return showTextRejected(error.fields);
        if (isApiError(error, 'alias_taken') || isApiError(error, 'alias_change_too_soon')) {
          return setErrors({ alias: t.errors[error.code] });
        }
        return setGeneral(errorMessage(error, t));
      }
    }

    try {
      onDone(await publish.mutateAsync({ id: recipeId, request: parsed.request }), editing);
    } catch (error) {
      if (isApiError(error, 'text_rejected')) return showTextRejected(error.fields);
      if (isApiError(error, 'diet_mismatch')) return setErrors({ diet: t.errors.diet_mismatch });
      if (isApiError(error, 'not_publishable')) {
        const reason = NotPublishableReasonSchema.safeParse(error.fields.recipe);
        return setGeneral(
          reason.success ? c.notPublishable[reason.data] : t.errors.not_publishable,
        );
      }
      // The alias is read again by the mutation, so its field shows up.
      return setGeneral(errorMessage(error, t));
    }
  };

  const aliasArea = alias.isPending ? (
    <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
  ) : alias.isError ? (
    <Notice tone="danger" message={errorMessage(alias.error, t)} testID="publish-alias-error">
      <Button
        variant="ghost"
        label={t.common.retry}
        onPress={() => void alias.refetch()}
        testID="publish-alias-retry"
      />
    </Notice>
  ) : needsAlias ? (
    <TextField
      label={s.alias}
      hint={s.aliasHint}
      value={aliasText}
      onChangeText={(text) => {
        setAliasText(text);
        changed();
      }}
      error={errors.alias}
      maxLength={COMMUNITY_LIMITS.aliasMax}
      autoCapitalize="none"
      autoCorrect={false}
      testID="publish-alias"
    />
  ) : (
    <AppText tone="muted" testID="publish-alias-as">
      {format(s.aliasAs, { alias: alias.data?.alias ?? '' })}
    </AppText>
  );

  return (
    <Screen
      testID="publish-sheet"
      footer={
        <>
          {!online ? (
            <AppText tone="muted" testID="publish-offline">
              {c.offline}
            </AppText>
          ) : null}
          <Button
            label={editing ? s.submitEdit : s.submit}
            onPress={() => void submit()}
            loading={busy}
            disabled={!online || busy || !alias.isSuccess}
            testID="publish-submit"
          />
          <Button variant="ghost" label={s.cancel} onPress={onCancel} testID="publish-cancel" />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {editing ? s.editTitle : s.title}
      </AppText>
      <View
        style={[styles.visibility, { backgroundColor: colors.surface, borderColor: colors.border }]}
        testID="publish-visibility"
      >
        <AppText>{s.visibility}</AppText>
      </View>

      {aliasArea}

      <TextField
        label={s.description}
        hint={s.descriptionHint}
        value={description}
        onChangeText={(text) => {
          setDescription(text);
          changed();
        }}
        error={errors.description}
        multiline
        maxLength={COMMUNITY_LIMITS.descriptionMax}
        inputStyle={styles.multiline}
        testID="publish-description"
      />
      <TextField
        label={s.steps}
        hint={s.stepsHint}
        value={steps}
        onChangeText={(text) => {
          setSteps(text);
          changed();
        }}
        error={errors.steps}
        multiline
        maxLength={COMMUNITY_LIMITS.stepsMax}
        inputStyle={styles.steps}
        testID="publish-steps"
      />
      <ToggleChips
        label={s.meals}
        options={MEALS.map((meal) => ({ value: meal, label: t.food.meals[meal] }))}
        selected={mealTypes}
        onToggle={(meal) => {
          setMealTypes((current) =>
            current.includes(meal) ? current.filter((m) => m !== meal) : [...current, meal],
          );
          changed();
        }}
        testID="publish-meals"
      />
      <ChoiceGroup<Diet>
        label={s.diet}
        options={(['none', 'vegetarian', 'vegan'] as const).map((value) => ({
          value,
          label: s.diets[value],
        }))}
        value={diet}
        onChange={(value) => {
          setDiet(value);
          changed();
        }}
        hint={s.dietHint}
        error={errors.diet}
        testID="publish-diet"
      />
      <TextField
        label={s.prepMinutes}
        value={prepText}
        onChangeText={(text) => {
          setPrepText(text);
          changed();
        }}
        error={errors.prepMinutes}
        keyboardType="number-pad"
        inputMode="numeric"
        maxLength={3}
        testID="publish-prep"
      />

      {general ? <Notice tone="danger" message={general} testID="publish-error" /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  visibility: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  steps: { minHeight: 140, textAlignVertical: 'top' },
});
