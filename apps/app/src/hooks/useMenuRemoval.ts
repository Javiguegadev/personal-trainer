import type { PlanContainer, PlannedMealItem } from '@pt/contracts';
import { formatShortDate, removeContainerChanges, type PlanChanges } from '@pt/core';
import { useFoodLog, usePlan } from '@/lib/api';
import { useI18n } from './useI18n';
import { useToday } from './useToday';

/** "Quitar este menú" of a planned item (spec 028 AC16), or null when it has nothing to remove. */
export interface MenuRemoval {
  container: PlanContainer;
  /** How many planned meals it removes. */
  count: number;
  /** "Se quitarán 14 comidas pendientes del menú del 15 dic al 21 dic. Lo que ya registraste se queda." */
  body: string;
  /** Built at the tap, so its time is the tap's. */
  build: (recordedAt: string) => { changes: PlanChanges; undo: PlanChanges };
}

/**
 * The live menu of `item` and its pending meals from today on (D8): the logged ones and the ones added
 * by hand stay, and so do the past days, which the planner no longer changes. Null when the item has
 * no live container, or nothing of it is pending (the action is hidden).
 */
export function useMenuRemoval(item: PlannedMealItem): MenuRemoval | null {
  const { t, format, locale } = useI18n();
  const today = useToday();
  const plan = usePlan(today);
  const log = useFoodLog(today);
  const container = plan.data?.containers?.find(
    (c) => c.id === item.containerId && c.kind === 'meal',
  );
  if (!container || !plan.data) return null;
  const items = plan.data.mealItems.filter((row) => row.localDate >= today);
  const logged = log.data ?? [];
  const { count } = removeContainerChanges(container, items, logged, '');
  if (count === 0) return null;
  const r = t.plan.removeMenu;
  const from = container.fromDate < today ? today : container.fromDate;
  const days =
    from === container.toDate
      ? format(r.oneDay, { day: formatShortDate(from, locale) })
      : format(r.range, {
          from: formatShortDate(from, locale),
          to: formatShortDate(container.toDate, locale),
        });
  return {
    container,
    count,
    body:
      count === 1
        ? format(r.bodyOne, { days })
        : format(r.bodyOther, { count: String(count), days }),
    build: (recordedAt) => {
      const { changes, undo } = removeContainerChanges(container, items, logged, recordedAt);
      return { changes, undo };
    },
  };
}
