import type { DailyCheckin } from '@pt/contracts';
import { blockEndsNextDay, sleepChipOf } from '@pt/core';
import { useI18n } from './useI18n';
import { useWeekText } from './useWeekText';

type CheckinLines = Pick<DailyCheckin, 'sleepMinutes' | 'stress'> &
  Partial<Pick<DailyCheckin, 'workShift' | 'shiftStartMinute' | 'shiftEndMinute'>>;

/**
 * The lines of a check-in (spec 011 AC5): "Sueño: 7–8 h", "Estrés: Normal", "Turno: Mañana · 7:00–15:00".
 * A check-in read only for its sleep and stress (a professional's nutrition scope, spec 022) has no shift.
 */
export function useCheckinText() {
  const { t, format } = useI18n();
  const text = useWeekText();
  const c = t.checkin;

  const shift = (value: CheckinLines) => {
    const { workShift, shiftStartMinute: start, shiftEndMinute: end } = value;
    if (workShift === null || workShift === undefined) return null;
    if (workShift === 'off' || start == null || end == null) return c.shiftChips[workShift];
    const hours = format(c.shiftHours, {
      shift: c.shiftChips[workShift],
      start: text.time(start),
      end: text.time(end),
    });
    return blockEndsNextDay({ startMinute: start, endMinute: end })
      ? `${hours} · ${t.week.endsNextDay}`
      : hours;
  };

  return {
    lines: (checkin: CheckinLines): string[] => {
      const shiftText = shift(checkin);
      return [
        checkin.sleepMinutes === null
          ? null
          : format(c.summarySleep, { value: c.sleepChips[sleepChipOf(checkin.sleepMinutes)] }),
        checkin.stress === null
          ? null
          : format(c.summaryStress, { value: c.stressChips[checkin.stress] }),
        shiftText === null ? null : format(c.summaryShift, { value: shiftText }),
      ].filter((line): line is string => line !== null);
    },
  };
}
