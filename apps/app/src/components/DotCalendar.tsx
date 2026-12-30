import { formatLongDate, formatShortDate, type CalendarDay } from '@pt/core';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import type { WeekdayKey } from './WeekdayChips';

const WEEKDAYS: WeekdayKey[] = [1, 2, 3, 4, 5, 6, 7];

/**
 * Weeks as rows of circles, Monday first (spec 042 AC7): filled on a day with training, empty without, with
 * an outline around today and nothing on the days to come. A day opens on a tap.
 */
export function DotCalendar({
  weeks,
  color,
  onDay,
}: {
  weeks: readonly { weekStart: string; days: CalendarDay[]; daysTrained: number }[];
  color: string;
  onDay: (date: string) => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const m = t.trainingTab.month;
  return (
    <View style={styles.calendar} testID="month-calendar">
      <View style={styles.week} aria-hidden>
        {WEEKDAYS.map((weekday) => (
          <View key={weekday} style={styles.cell}>
            <AppText variant="caption" tone="muted">
              {t.week.weekdayShort[weekday]}
            </AppText>
          </View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week.weekStart}>
          {/* What a screen reader says of the week, before its days. */}
          <View
            role="img"
            accessible
            accessibilityLabel={format(week.daysTrained === 1 ? m.weekOne : m.weekOther, {
              date: formatShortDate(week.weekStart, locale),
              days: week.daysTrained,
            })}
            style={styles.weekLabel}
            testID={`month-week-${week.weekStart}`}
          />
          <View style={styles.week}>
            {week.days.map((day) =>
              day.future ? (
                <View key={day.date} style={styles.cell} />
              ) : (
                <Pressable
                  key={day.date}
                  role="button"
                  accessibilityLabel={format(day.trained ? m.dayTrained : m.dayEmpty, {
                    day: formatLongDate(day.date, locale),
                  })}
                  onPress={() => onDay(day.date)}
                  testID={`month-day-${day.date}`}
                  style={({ pressed }) => [styles.cell, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <View
                    style={[
                      styles.outline,
                      { borderColor: day.isToday ? colors.text : 'transparent' },
                    ]}
                  >
                    <View
                      style={[
                        styles.dot,
                        day.trained
                          ? { backgroundColor: color, borderColor: color }
                          : { borderColor: colors.textMuted },
                      ]}
                    />
                  </View>
                </Pressable>
              ),
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Into the padding of the card, so a day keeps 44 px on a phone of 360 px.
  calendar: { marginHorizontal: -tokens.space.sm },
  week: { flexDirection: 'row' },
  weekLabel: { height: 1 },
  cell: {
    flex: 1,
    minHeight: tokens.layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outline: { borderWidth: 2, borderRadius: tokens.radius.full, padding: 3 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1 },
});
