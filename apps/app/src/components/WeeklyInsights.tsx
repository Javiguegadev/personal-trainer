import { needsInsightTexts } from '@pt/api-client';
import type { Profile, WeeklyInsights as Insights } from '@pt/contracts';
import { formatList, insightsOffered } from '@pt/core';
import { tokens } from '@pt/ui';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useInsightText } from '@/hooks/useInsightText';
import { useOnline } from '@/hooks/useOnline';
import { useReviewText } from '@/hooks/useReviewText';
import { useInsights, useInsightTexts } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { InsightRow } from './InsightRow';

/** With this many areas without data, "nothing stands out" would claim a look nobody could take. */
const TOO_FEW_AREAS = 3;

interface Props {
  /** The week of the review it goes with. */
  weekStart: string;
  profile: Profile;
  today: string;
}

/**
 * "Lo que vemos en tus semanas" (spec 035), under the review of the same week: the facts with the app's
 * wording, replaced in place by the AI's when the plan has it (AC7). Offline, the last ones received.
 */
export function WeeklyInsights({ weekStart, profile, today }: Props) {
  const { t, locale } = useI18n();
  const online = useOnline();
  const offered = insightsOffered(profile.safetyFlags);
  const query = useInsights(today, { enabled: offered });
  const { mutate, isPending } = useInsightTexts();
  const asked = useRef<string | null>(null);
  const { data } = query;
  const insights = data?.insights?.weekStart === weekStart ? data.insights : null;

  // Once per opening and language: a failure waits for the next one (AC8).
  const wanted = online && offered && insights !== null && needsInsightTexts(data, locale);
  useEffect(() => {
    const key = `${weekStart}-${locale}`;
    if (!wanted || asked.current === key) return;
    asked.current = key;
    mutate({ weekStart, locale });
  }, [wanted, weekStart, locale, mutate]);

  if (!offered) return null;
  const i = t.insights;
  if (!insights) {
    if (query.isError) {
      return (
        <Card title={i.title} testID="insights">
          <AppText tone="muted">{i.loadError}</AppText>
          <View style={styles.start}>
            <Button
              variant="secondary"
              label={t.common.retry}
              onPress={() => void query.refetch()}
              testID="insights-retry"
            />
          </View>
        </Card>
      );
    }
    return query.isFetching ? (
      <Card title={i.title} testID="insights">
        <AppText tone="muted">{i.loading}</AppText>
      </Card>
    ) : null;
  }
  return (
    <Card title={i.title} testID="insights">
      <InsightsContent insights={insights} today={today} writing={isPending} />
    </Card>
  );
}

function InsightsContent({
  insights,
  today,
  writing,
}: {
  insights: Insights;
  today: string;
  writing: boolean;
}) {
  const { t, format, locale } = useI18n();
  const { factsOf, openingOf, isWritten } = useInsightText();
  const i = t.insights;
  if (insights.patterns.length === 0) {
    const { missing } = insights;
    return (
      <>
        {missing.length < TOO_FEW_AREAS ? <AppText testID="insights-none">{i.none}</AppText> : null}
        {missing.length > 0 ? (
          <AppText tone="muted" testID="insights-missing">
            {format(i.missing, {
              list: formatList(
                missing.map((area) => i.missingAreas[area]),
                locale,
              ),
            })}
          </AppText>
        ) : null}
      </>
    );
  }
  const opening = openingOf(insights);
  return (
    <>
      {opening ? <AppText testID="insights-opening">{opening}</AppText> : null}
      {factsOf(insights).map((fact) => (
        <InsightRow key={fact.pattern.kind} fact={fact} today={today} />
      ))}
      {writing ? (
        <AppText variant="caption" tone="muted" testID="insights-writing">
          {i.writing}
        </AppText>
      ) : null}
      <AppText variant="caption" tone="muted" testID="insights-note">
        {isWritten(insights) ? `${i.writtenWithAi} ${i.note}` : i.note}
      </AppText>
    </>
  );
}

/** What stood out in an earlier week, folded under its review (AC6). */
export function PastInsights({ weekStart, profile, today }: Props) {
  const { t, format } = useI18n();
  const text = useReviewText(profile.units);
  const { factsOf } = useInsightText();
  const [open, setOpen] = useState(false);
  const offered = insightsOffered(profile.safetyFlags);
  const { data } = useInsights(today, { enabled: offered });
  const insights = data?.history.find((week) => week.weekStart === weekStart);
  if (!offered || !insights || insights.patterns.length === 0) return null;
  const { show, hide } = t.insights.history;
  return (
    <>
      <View style={styles.fold}>
        <Button
          variant="ghost"
          label={format(open ? hide : show, { range: text.range(weekStart) })}
          onPress={() => setOpen(!open)}
          testID={`past-insights-${weekStart}`}
        />
      </View>
      {open ? (
        <View style={styles.past}>
          {factsOf(insights).map((fact) => (
            <InsightRow key={fact.pattern.kind} fact={fact} today={today} past />
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  fold: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
  past: { gap: tokens.space.md },
});
