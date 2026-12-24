import type { ChallengeKind, WeeklyChallenge as Week } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useChallengeState } from '@/hooks/useChallengeState';
import { useChallengeText } from '@/hooks/useChallengeText';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useChallengeActions } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';

/**
 * "Reto de la semana" and the way to "Logros" on Progress (spec 036). Nothing with the switch off or a safety
 * rule (AC13, AC17); offline, the last state received without its buttons (AC16).
 */
export function WeeklyChallenge() {
  const { t, format } = useI18n();
  const router = useRouter();
  const { query, data, week, allowed, today } = useChallengeState();
  const c = t.challenges;
  if (!allowed || query.data?.status === 'hidden' || data?.status === 'off') return null;
  if (!data) {
    return (
      <Card title={c.title} testID="challenge">
        <AppText tone="muted">{query.isError ? c.loadError : t.common.loading}</AppText>
        {query.isError ? (
          <View style={styles.start}>
            <Button
              variant="secondary"
              label={t.common.retry}
              onPress={() => void query.refetch()}
              testID="challenge-retry"
            />
          </View>
        ) : null}
      </Card>
    );
  }
  const recognised = data.unseen.recognised.length;
  const a = t.achievements;
  return (
    <>
      <Card title={c.title} testID="challenge">
        {week ? <WeekContent week={week} today={today} /> : <NextMonday />}
      </Card>
      {recognised > 0 ? (
        <AppText tone="muted" testID="achievements-recognised">
          {recognised === 1 ? a.recognisedOne : format(a.recognisedOther, { count: recognised })}
        </AppText>
      ) : null}
      <View style={styles.start}>
        <Button
          variant="secondary"
          label={format(a.open, { points: data.points })}
          onPress={() => router.push('/achievements')}
          testID="open-achievements"
        />
      </View>
    </>
  );
}

const NextMonday = () => {
  const { t } = useI18n();
  return (
    <AppText tone="muted" testID="challenge-next">
      {t.challenges.nextMonday}
    </AppText>
  );
};

function WeekContent({ week, today }: { week: Week; today: string }) {
  const { t } = useI18n();
  const online = useOnline();
  const text = useChallengeText();
  const [changing, setChanging] = useState(false);
  const { choose } = useChallengeActions();
  const c = t.challenges;
  const { chosen, completedOn } = week;

  if (completedOn !== null) {
    return (
      <>
        {chosen ? (
          <AppText weight="bold" testID="challenge-done">
            ✓ {text.done(chosen.kind, chosen.target)}
          </AppText>
        ) : null}
        <NextMonday />
      </>
    );
  }
  const offers = week.offers.filter((o) => o.available && o.kind !== chosen?.kind);
  const pick = (kind: ChallengeKind | null) =>
    choose.mutate(
      { weekStart: week.weekStart, kind, today },
      { onSettled: () => setChanging(false) },
    );
  const disabled = !online || choose.isPending;
  const listed = chosen === null || changing;
  return (
    <>
      {chosen ? (
        <View style={styles.offer}>
          <AppText>{text.goal(chosen.kind, chosen.target)}</AppText>
          <AppText weight="bold" testID="challenge-progress">
            {text.progress(chosen)}
          </AppText>
        </View>
      ) : null}
      {chosen === null && offers.length === 0 ? <NextMonday /> : null}
      {listed && offers.length > 0 ? (
        <>
          {chosen === null ? <AppText tone="muted">{c.intro}</AppText> : null}
          {offers.map((offer) => {
            const goal = text.goal(offer.kind, offer.target);
            const usual = text.usual(offer);
            return (
              <View key={offer.kind} style={styles.offer} testID={`challenge-offer-${offer.kind}`}>
                <AppText>{usual ? `${goal} ${usual}` : goal}</AppText>
                <View style={styles.start}>
                  <Button
                    variant="secondary"
                    label={c.choose}
                    accessibilityLabel={`${c.choose}: ${goal}`}
                    disabled={disabled}
                    onPress={() => pick(offer.kind)}
                    testID={`challenge-choose-${offer.kind}`}
                  />
                </View>
              </View>
            );
          })}
        </>
      ) : null}
      {chosen ? (
        <View style={styles.actions}>
          {offers.length > 0 ? (
            <Button
              variant="ghost"
              label={changing ? c.keep : c.change}
              disabled={disabled}
              onPress={() => setChanging(!changing)}
              testID="challenge-change"
            />
          ) : null}
          <Button
            variant="ghost"
            label={c.drop}
            disabled={disabled}
            onPress={() => pick(null)}
            testID="challenge-drop"
          />
        </View>
      ) : null}
      {online ? null : (
        <AppText variant="caption" tone="muted" testID="challenge-offline">
          {c.offline}
        </AppText>
      )}
      {choose.isError ? <Notice tone="danger" message={errorMessage(choose.error, t)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: 'flex-start' },
  offer: { gap: tokens.space.xs },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tokens.space.sm,
    marginLeft: -tokens.space.md,
  },
});
