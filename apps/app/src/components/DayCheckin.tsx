import type { DailyCheckin } from '@pt/contracts';
import type { DayAccess } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useCheckinActions } from '@/hooks/useCheckin';
import { useCheckinText } from '@/hooks/useCheckinText';
import { useI18n } from '@/hooks/useI18n';
import { usePendingCheckinDates } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { SyncBadge } from './SyncBadge';

/**
 * "Cómo estaba" on the day screen (spec 011 AC5): the day's check-in (sleep, stress, shift with its
 * hours) or "Sin check-in". Today and the 27 days before offer "Añadir" / "Cambiar" / "Borrar"; older
 * days are read-only. The caller leaves it out on future days.
 */
export function DayCheckin({
  checkin,
  date,
  access,
}: {
  checkin: DailyCheckin | null;
  date: string;
  access: DayAccess;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const checkinText = useCheckinText();
  const actions = useCheckinActions();
  const pending = usePendingCheckinDates().includes(date);
  const c = t.checkin;
  const open = () => router.push({ pathname: '/checkin/[date]', params: { date } });

  const lines = checkin ? checkinText.lines(checkin) : [];

  return (
    <Card title={c.section} aside={pending ? <SyncBadge /> : null} testID="day-checkin">
      {lines.length > 0 ? (
        lines.map((line) => (
          <AppText key={line} testID="day-checkin-line">
            {line}
          </AppText>
        ))
      ) : (
        <AppText tone="muted" testID="day-checkin-none">
          {c.none}
        </AppText>
      )}
      {access === 'add' ? (
        <View style={styles.actions}>
          <Button
            variant="secondary"
            label={checkin ? c.change : c.add}
            onPress={open}
            testID={checkin ? 'day-checkin-change' : 'day-checkin-add'}
          />
          {checkin ? (
            <Button
              variant="ghost"
              label={c.remove}
              accessibilityLabel={c.delete}
              onPress={() => actions.remove(date)}
              testID="day-checkin-delete"
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
