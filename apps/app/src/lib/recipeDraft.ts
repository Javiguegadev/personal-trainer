/**
 * The recipe being made or edited (spec 020 AC9, AC16): its ingredients live in memory so the add screen
 * in picking mode, a screen above the recipe screen, can add to them (the pattern of `routineDraft`).
 * Nothing reaches the API until "Guardar receta"; leaving the recipe screen drops them. The add screen
 * under the recipe screen hears when a recipe is saved, to open its portion sheet (AC13).
 */
import type { Food, Portion } from '@pt/contracts';
import type { RecipeDraftIngredient } from '@pt/core';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { newId } from './id';

let ingredients: readonly RecipeDraftIngredient[] = [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setRecipeIngredients(next: readonly RecipeDraftIngredient[]): void {
  ingredients = next;
  for (const listener of listeners) listener();
}

/** "Añadir a la receta" of the add screen in picking mode (AC9). */
export function addRecipeIngredient(food: Food, portion: Portion): void {
  setRecipeIngredients([...ingredients, { kind: 'food', id: newId(), food, portion }]);
}

export function useRecipeIngredients(): readonly RecipeDraftIngredient[] {
  return useSyncExternalStore(
    subscribe,
    () => ingredients,
    () => ingredients,
  );
}

/** A recipe just saved: a new one is logged next (AC13), an edited one only says so (AC16). */
export interface SavedRecipe {
  food: Food;
  created: boolean;
}

const savedListeners = new Set<(saved: SavedRecipe) => void>();

/** Told to the screens that listen now; with none listening (a link opened the form), nobody. */
export function announceSavedRecipe(saved: SavedRecipe): void {
  for (const listener of savedListeners) listener(saved);
}

export function useSavedRecipe(onSaved: (saved: SavedRecipe) => void): void {
  const latest = useRef(onSaved);
  useEffect(() => {
    latest.current = onSaved;
  });
  useEffect(() => {
    const listener = (saved: SavedRecipe) => latest.current(saved);
    savedListeners.add(listener);
    return () => {
      savedListeners.delete(listener);
    };
  }, []);
}
