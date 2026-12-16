import { FOOD_LOG_DAYS } from '@pt/api-client';
import type { Profile, WaterEntry, WaterFoodDrink } from '@pt/contracts';
import {
  addDays,
  checkWaterDayLimit,
  currentFoodDrinks,
  waterCardView,
  waterDrankAt,
  type WaterCardView,
} from '@pt/core';
import { useMemo } from 'react';
import {
  useDeleteWaterEntry,
  useFoodLog,
  usePendingWaterWrites,
  useSaveWaterEntry,
  useSetWaterHotDay,
  useSetWaterTarget,
  useWaterDay,
} from '@/lib/api';
import { newId } from '@/lib/id';
import { useToday } from './useToday';

export interface WaterDayView extends WaterCardView {
  /** The counted drinks of the food log as the device sees them now (D6). */
  drinks: WaterFoodDrink[];
}

/**
 * One day of the water counter (spec 023): the cached day, and what the card and the detail show. A
 * meal item deleted or changed offline counts at once (D6): the drinks are read against the cached
 * food log, which holds the last 8 days.
 */
export function useWaterDayView(date: string, profile: Profile) {
  const today = useToday();
  const query = useWaterDay(date, today);
  const log = useFoodLog(today);
  const pending = usePendingWaterWrites();
  const day = query.data;
  const inLog = date >= addDays(today, -(FOOD_LOG_DAYS - 1));
  const view = useMemo((): WaterDayView | null => {
    if (!day) return null;
    const items = log.data && inLog ? log.data.filter((item) => item.localDate === date) : null;
    const drinks = currentFoodDrinks(day.foodDrinks, items);
    return {
      drinks,
      ...waterCardView({
        entries: day.entries,
        drinks,
        target: day.target,
        flags: profile.safetyFlags,
      }),
    };
  }, [day, log.data, inLog, date, profile.safetyFlags]);
  return { query, day, view, today, pending: pending > 0 };
}

/** The writes of one day: each is shown at once and queued offline (AC8). */
export function useWaterActions(date: string) {
  const today = useToday();
  const save = useSaveWaterEntry();
  const remove = useDeleteWaterEntry();
  const hotDay = useSetWaterHotDay();
  const target = useSetWaterTarget();
  return {
    /**
     * Adds an entry drunk now (on a day before, at the same clock time, D17). Refused on the device
     * when it would take the day above 10 L (AC10): the API would answer 400. `countedMl` is what the
     * day counts now.
     */
    add: (ml: number, countedMl: number): { entry: WaterEntry } | { error: 'day_limit' } => {
      if (checkWaterDayLimit(countedMl, ml)) return { error: 'day_limit' };
      const now = new Date();
      const entry: WaterEntry = {
        id: newId(),
        localDate: date,
        ml,
        drankAt: waterDrankAt(date, today, now),
        recordedAt: now.toISOString(),
      };
      save.mutate({ ...entry, today });
      return { entry };
    },
    /** Deletes an entry; a tombstone, so an older write from another device cannot bring it back. */
    remove: (entry: Pick<WaterEntry, 'id'>) =>
      remove.mutate({
        id: entry.id,
        localDate: date,
        recordedAt: new Date().toISOString(),
        today,
      }),
    /** Brings back a deleted entry (its "Deshacer"): the same id, written again now. */
    restore: (entry: WaterEntry) =>
      save.mutate({ ...entry, recordedAt: new Date().toISOString(), today }),
    setHotDay: (on: boolean) =>
      hotDay.mutate({ localDate: date, hotDay: on, recordedAt: new Date().toISOString(), today }),
    /** The user's own target in ml, or null for the computed one (AC3). */
    setOwnTarget: (ml: number | null) => target.mutate({ ml }),
  };
}
