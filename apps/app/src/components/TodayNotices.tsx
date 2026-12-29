import { pendingProposals } from '@pt/api-client';
import type { Profile } from '@pt/contracts';
import { adaptationToShow } from '@pt/core';
import { tokens } from '@pt/ui';
import { Fragment, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAdaptation } from '@/hooks/useAdaptation';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { useProposals } from '@/lib/api';
import { useDismissedAdaptationWeek } from '@/lib/reviewPrefs';
import { Button } from './Button';
import { HealthMoreCard, useHealthMoreOffer } from './HealthMoreCard';
import { HealthTodayCard, useHealthOffer } from './HealthTodayCard';
import { NotificationsTodayCard, useNotificationsOffer } from './NotificationsTodayCard';
import { TodayMealPlanJob, useMealPlanJobCard } from './TodayMealPlanJob';
import { TodayProgramJob, useProgramJobCard } from './TodayProgramJob';
import { TodayProLinks, usePendingProLinks } from './TodayProLinks';
import { TodayProposals } from './TodayProposals';
import { TrainingAdaptationCard } from './TrainingAdaptationCard';
import { TodayReview, useReviewToShow } from './WeeklyReviewCard';

/**
 * The cards that wait for an answer (spec 039 AC7): the first one open, the rest behind "2 avisos más". Errors
 * and safety notices never come here (AC8).
 */
export function TodayNotices({ profile, hasTargets }: { profile: Profile; hasTargets: boolean }) {
  const { t, format } = useI18n();
  const today = useToday();
  const [open, setOpen] = useState(false);
  const proposals = pendingProposals(useProposals().data);
  const adaptation = useAdaptation(profile).data;
  const adaptationShown = adaptationToShow(adaptation, useDismissedAdaptationWeek());

  const notices = [
    {
      key: 'links',
      waits: usePendingProLinks().length > 0,
      card: <TodayProLinks />,
    },
    { key: 'proposals', waits: proposals.length > 0, card: <TodayProposals /> },
    {
      key: 'menu',
      waits: useMealPlanJobCard(profile, hasTargets) != null,
      card: <TodayMealPlanJob profile={profile} hasTargets={hasTargets} />,
    },
    {
      key: 'program',
      waits: useProgramJobCard(profile) != null,
      card: <TodayProgramJob profile={profile} />,
    },
    {
      key: 'review',
      waits: useReviewToShow(today) != null,
      card: <TodayReview profile={profile} today={today} />,
    },
    {
      key: 'adaptation',
      waits: !adaptation?.managedByProfessional && adaptationShown != null,
      card: <TrainingAdaptationCard profile={profile} />,
    },
    {
      key: 'health',
      waits: useHealthOffer() !== null,
      card: <HealthTodayCard profile={profile} />,
    },
    {
      // For a device connected before spec 040: never together with the card above.
      key: 'health-more',
      waits: useHealthMoreOffer(profile),
      card: <HealthMoreCard profile={profile} onToday />,
    },
    {
      key: 'notifications',
      waits: useNotificationsOffer(profile),
      card: <NotificationsTodayCard profile={profile} />,
    },
  ].filter((notice) => notice.waits);
  if (notices.length === 0) return null;

  const more = notices.length - 1;
  const n = t.today.notices;
  return (
    <View style={styles.group} testID="today-notices">
      {(open ? notices : notices.slice(0, 1)).map((notice) => (
        <Fragment key={notice.key}>{notice.card}</Fragment>
      ))}
      {more > 0 ? (
        <View style={styles.start}>
          <Button
            variant="ghost"
            label={
              open ? n.less : more === 1 ? n.moreOne : format(n.moreOther, { count: String(more) })
            }
            onPress={() => setOpen(!open)}
            testID={open ? 'notices-less' : 'notices-more'}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  start: { alignSelf: 'flex-start' },
});
