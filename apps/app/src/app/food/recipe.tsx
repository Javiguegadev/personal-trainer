import { showsFoodNumbers, voiceRecipeFromForm, type RecipeDraftIngredient } from '@pt/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { RecipeForm } from '@/components/RecipeForm';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useMe, useRecipe } from '@/lib/api';
import { newId } from '@/lib/id';
import { announceSavedRecipe } from '@/lib/recipeDraft';
import { readVoiceSummary, replaceVoiceRow } from '@/lib/voiceDraft';

/**
 * The recipe screen (spec 020 AC8–AC18): a new recipe, or `?id=` to edit one. Opened over the add
 * screen ("Crear receta" in "Mis alimentos", "Editar" in a recipe's portion sheet); after "Guardar" the
 * add screen underneath logs a new recipe (AC13) or says an edited one was saved (AC16). `?voice=` is
 * a line of a voice command's summary (spec 021 D9): "Listo" puts the recipe back into the summary.
 */
export default function RecipeRoute() {
  const me = useMe();
  const { id, voice } = useLocalSearchParams<{ id?: string; voice?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  const showNumbers = showsFoodNumbers(me.data.profile.safetyFlags);
  if (voice) return <VoiceRecipeScreen rowKey={voice} showNumbers={showNumbers} />;
  return <RecipeScreen id={id ?? null} showNumbers={showNumbers} />;
}

function RecipeScreen({ id, showNumbers }: { id: string | null; showNumbers: boolean }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const recipe = useRecipe(id, locale);
  const [newRecipeId] = useState(() => newId());
  const close = () => (router.canGoBack() ? router.back() : router.replace('/food'));
  const cancel = (
    <Button variant="ghost" label={t.food.portion.cancel} onPress={close} testID="recipe-cancel" />
  );

  if (id && recipe.isError) {
    return (
      <Screen testID="recipe-load-error" footer={cancel}>
        <Notice tone="danger" message={t.food.recipe.loadError} />
        <Button
          label={t.common.retry}
          onPress={() => void recipe.refetch()}
          testID="recipe-retry"
        />
      </Screen>
    );
  }
  if (id && !recipe.data) {
    return (
      <Screen testID="recipe-loading" footer={cancel}>
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      </Screen>
    );
  }
  return (
    <RecipeForm
      recipeId={id ?? newRecipeId}
      recipe={id ? (recipe.data ?? null) : null}
      showNumbers={showNumbers}
      onSaved={(food, created) => {
        announceSavedRecipe({ food, created });
        close();
      }}
      onCancel={close}
    />
  );
}

/**
 * The recipe of a command in the recipe form (D9). Each ingredient keeps the index it had in the
 * command, so one left as it was keeps the words said. Without the summary (the sheet was closed, or
 * the page reloaded) there is nothing to edit.
 */
function VoiceRecipeScreen({ rowKey, showNumbers }: { rowKey: string; showNumbers: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const [start] = useState(() => {
    const op = readVoiceSummary()?.rows.find((row) => row.key === rowKey)?.op;
    if (op?.kind !== 'create_recipe') return null;
    const ingredients: RecipeDraftIngredient[] = op.ingredients.map((i) => ({
      kind: 'food',
      id: newId(),
      food: i.food,
      portion: i.portion,
    }));
    return { op, ingredients, from: new Map(ingredients.map((i, index) => [i.id, index])) };
  });
  const [recipeId] = useState(() => newId());

  if (!start) {
    return (
      <Screen testID="recipe-voice-gone">
        <Notice tone="info" message={t.voice.command.editor.gone} />
        <Button variant="secondary" label={t.food.portion.cancel} onPress={close} />
      </Screen>
    );
  }
  const { op } = start;
  return (
    <RecipeForm
      recipeId={recipeId}
      recipe={null}
      showNumbers={showNumbers}
      onSaved={close}
      onCancel={close}
      voice={{
        name: op.name,
        unit: op.unit,
        servings: op.servings,
        totalQuantity: op.totalQuantity,
        ingredients: start.ingredients,
        onDone: (values, answered) => {
          const edited = voiceRecipeFromForm(op, {
            ...values,
            ingredients: values.ingredients.flatMap((i) =>
              i.kind === 'food'
                ? [{ food: i.food, portion: i.portion, from: start.from.get(i.id) ?? null }]
                : [],
            ),
          });
          if (!edited.ok) return false;
          replaceVoiceRow(rowKey, edited.value, answered);
          close();
          return true;
        },
      }}
    />
  );
}
