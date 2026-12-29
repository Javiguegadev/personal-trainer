import type { DailyCheckin, Readiness } from '@pt/contracts';
import { readinessLine, type ReadinessPlan } from '@pt/core';
import { useI18n } from './useI18n';
import { useReadinessText } from './useReadinessText';

/** The recovery in words and its reason (spec 039 AC10): the same on Today and on Salud (spec 041 AC10). */
export function useRecoveryText() {
  const { t } = useI18n();
  const text = useReadinessText();
  const tile = t.today.tiles;
  return (checkin: DailyCheckin | null, readiness: Readiness, plan: ReadinessPlan) => ({
    state: readiness.level === 'unknown' ? tile.noDataToday : tile.recoveryState[readiness.level],
    reason: checkin
      ? text.line(readinessLine(readiness, plan, checkin.sleepMinutes !== null))
      : tile.addCheckin,
  });
}
