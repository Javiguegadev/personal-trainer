import { insightAction, isoWeekday, addDays } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import type { InsightFact } from '@/hooks/useInsightText';
import { AppText } from './AppText';
import { Button } from './Button';
import { PassageSources } from './PassageSources';

/** The next date that falls on the weekday, today included. */
const nextWeekday = (today: string, weekday: number) =>
  addDays(today, (weekday - isoWeekday(today) + 7) % 7);

/** One fact of the week (spec 035 AC1, AC5): its words, its period, its source and one way to act. */
export function InsightRow({
  fact,
  today,
  past = false,
}: {
  fact: InsightFact;
  today: string;
  /** Of an earlier week: only what was seen. */
  past?: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const i = t.insights;
  const { pattern } = fact;
  const testID = `${past ? 'past-insight' : 'insight'}-${pattern.kind}`;
  const action = past ? null : insightAction(pattern);
  const open = () =>
    pattern.kind === 'plan_weekday'
      ? router.push({
          pathname: '/day/[date]',
          params: { date: nextWeekday(today, pattern.weekday) },
        })
      : router.push({ pathname: '/food/add', params: { date: today } });
  return (
    <View style={styles.row} testID={testID}>
      <AppText testID={`${testID}-text`}>{fact.text}</AppText>
      {fact.idea && !past ? (
        <AppText tone="muted" testID={`${testID}-idea`}>
          {fact.idea}
        </AppText>
      ) : null}
      {fact.coincidence ? (
        <AppText variant="caption" tone="muted">
          {i.coincidence}
        </AppText>
      ) : null}
      {pattern.limits.includes('ask_doctor') ? (
        <AppText variant="caption" tone="muted">
          {i.askDoctor}
        </AppText>
      ) : null}
      <AppText variant="caption" tone="muted" testID={`${testID}-period`}>
        {fact.period}
      </AppText>
      <PassageSources cited={fact.cited} testID={`${testID}-source`} />
      {action ? (
        <View style={styles.action}>
          <Button
            variant="secondary"
            label={i.actions[action]}
            onPress={open}
            testID={`${testID}-action`}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: tokens.space.xs },
  action: { alignSelf: 'flex-start', marginTop: tokens.space.xs },
});
