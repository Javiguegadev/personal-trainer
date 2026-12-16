/**
 * A dish version chosen on the dish screen opened from the add screen (spec 025 AC3): the add screen
 * underneath hears it and opens the portion sheet of that version, in its own mode (the log or the
 * plan of its day). The pattern of `announceSavedRecipe` (spec 020).
 */
import type { Food } from '@pt/contracts';
import { useEffect, useRef } from 'react';

const listeners = new Set<(food: Food) => void>();

/** Told to the screens that listen now; with none listening (a link opened the dish), nobody. */
export function announceDishChoice(food: Food): boolean {
  for (const listener of listeners) listener(food);
  return listeners.size > 0;
}

export function useDishChoice(onChoice: (food: Food) => void): void {
  const latest = useRef(onChoice);
  useEffect(() => {
    latest.current = onChoice;
  });
  useEffect(() => {
    const listener = (food: Food) => latest.current(food);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
