import { showsFoodNumbers } from '@pt/core';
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

/**
 * The recipe screen (spec 020 AC8–AC18): a new recipe, or `?id=` to edit one. Opened over the add
 * screen ("Crear receta" in "Mis alimentos", "Editar" in a recipe's portion sheet); after "Guardar" the
 * add screen underneath logs a new recipe (AC13) or says an edited one was saved (AC16).
 */
export default function RecipeRoute() {
  const me = useMe();
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  return (
    <RecipeScreen id={id ?? null} showNumbers={showsFoodNumbers(me.data.profile.safetyFlags)} />
  );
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
