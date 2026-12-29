import type { Profile } from '@pt/contracts';
import { asksShift, checkinAnswered, checkinDue, dayNotices } from '@pt/core';
import { useChallengeState } from '@/hooks/useChallengeState';
import { importedSleepOf, useTodayPlan, useTodayReadiness } from '@/hooks/useCheckin';
import { useCheckinPrefs } from '@/lib/checkinPrefs';
import { profileActivities, profileWeek } from '@/lib/week';
import { CheckinCard } from './CheckinCard';
import { DayNotices } from './DayNotices';
import { TodaySleepRecovery } from './TodaySleepRecovery';

/**
 * The check-in block of Today (spec 011): the card while it can change something today (AC1), the
 * sleep and recovery tiles otherwise (AC4, spec 039 AC9–AC11), and the notices of today's shift (AC12). Nothing until the cached
 * check-ins are known, rather than a card that disappears a moment later. A check-in the import made
 * with only the sleep still shows the card until the user answers or skips it (spec 027 D3).
 */
export function TodayCheckin({ profile }: { profile: Profile }) {
  const { checkin, readiness, checkins, today, settled } = useTodayReadiness();
  const prefs = useCheckinPrefs();
  const plan = useTodayPlan(profile);
  const { week } = useChallengeState();
  if (!settled) return null;

  const { workPattern } = profileWeek(profile);
  const activities = profileActivities(profile);
  const due = checkinDue({
    today,
    activities,
    workPattern,
    hasCheckin: checkinAnswered(checkin ?? undefined),
    skippedOn: prefs.skippedOn,
    challenge: week?.chosen?.kind === 'checkin_days' && week.completedOn === null,
  });
  const notices = dayNotices({ date: today, plannedActivities: activities, checkins });

  return (
    <>
      {due ? (
        // A sync that brings today's sleep after the card opened fills it in (spec 027 AC9).
        <CheckinCard
          key={importedSleepOf(checkin) ?? 'none'}
          checkins={checkins}
          today={today}
          asksShift={asksShift(workPattern)}
        />
      ) : (
        <TodaySleepRecovery
          checkin={checkin}
          readiness={readiness}
          plan={plan}
          checkins={checkins}
          today={today}
        />
      )}
      <DayNotices notices={notices} activities={activities} date={today} today={today} />
    </>
  );
}
