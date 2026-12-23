import { notificationAllowed, answeredCheckinDates, planReminders } from '@pt/core';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useDayStartMinute, useToday } from '@/hooks/useToday';
import { useCheckins, useMe, usePlan, useReview, useWorkouts } from '@/lib/api';
import { toNotices } from '@/lib/notifications/notices';
import { recordOpenedDay, useNotificationState } from '@/lib/notifications/state';
import { checkNotifications, syncNotifications } from '@/lib/notifications/sync';
import { useDismissedReviewWeek } from '@/lib/reviewPrefs';

const pad = (n: number) => String(n).padStart(2, '0');

/** The phone's wall clock, whatever "Mi día empieza a las" says. */
function wallClock() {
  const now = new Date();
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    minute: now.getHours() * 60 + now.getMinutes(),
  };
}

/**
 * Keeps the phone's notices as the data says (spec 034 AC6): on app open, each time it comes back to the
 * front and after any change of the plan, the check-ins, the workouts, the settings or the safety flags.
 * It reads the cached lists, so it works offline. Mounted once, in the signed-in app.
 */
export function useNotificationSync(): void {
  const { t, locale } = useI18n();
  const user = useAuth().session?.userId ?? null;
  const online = useOnline();
  const today = useToday();
  const dayStartMinute = useDayStartMinute();
  const profile = useMe({ enabled: false }).data?.profile;
  const { settings, openedReviewWeek } = useNotificationState();
  const dismissedWeek = useDismissedReviewWeek();
  const { kinds } = settings;
  const flags = profile?.safetyFlags;
  const stopped = flags?.includes('ed_soft_stop') ?? false;

  const plan = usePlan(today, { enabled: kinds.session && !stopped }).data;
  const workouts = useWorkouts(today, { enabled: kinds.session && !stopped }).data;
  const checkins = useCheckins(today, { enabled: kinds.checkin && !stopped }).data;
  const review = useReview(today, { enabled: kinds.review && !stopped }).data?.review;

  useEffect(() => recordOpenedDay(today), [today]);

  // Apart from the sync, which waits for the lists: the permission may change in the phone's settings.
  useEffect(() => {
    const check = () => void checkNotifications().catch(() => undefined);
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => subscription.remove();
  }, []);

  const run = useCallback(() => {
    if (!user || !flags) return;
    // Without a list the plan would lack its reminders: what is scheduled stays until it loads.
    const waiting =
      (kinds.session && (!plan || !workouts)) || (kinds.checkin && checkins === undefined);
    if (waiting && !stopped) return;
    const done = new Set((workouts ?? []).map((w) => w.plannedWorkoutId));
    // Opened, closed with "Entendido" or decided on Today: seen all the same.
    const decided =
      review && review.status !== 'proposed' && review.status !== 'no_change'
        ? review.weekStart
        : null;
    const seen = [openedReviewWeek, dismissedWeek, decided].filter((week) => week !== null).sort();
    const reminders = planReminders({
      settings: { ...settings, kinds },
      now: wallClock(),
      dayStartMinute,
      flags,
      onboardedOn: profile?.onboardingCompletedAt?.slice(0, 10) ?? today,
      openedReviewWeek: seen.at(-1) ?? null,
      sessions: (plan?.workouts ?? []).map((s) => ({
        localDate: s.localDate,
        startMinute: s.startMinute,
        done: done.has(s.id),
      })),
      checkinDates: answeredCheckinDates(checkins ?? []),
    });
    const proposal = kinds.proposal && notificationAllowed('proposal', flags);
    // Kept with `ed_soft_stop`: the API reads the flag again before each push (AC16).
    const ready = kinds.ready;
    void syncNotifications({
      user,
      notices: toNotices(reminders, t.notifications.texts, locale),
      device:
        proposal || ready
          ? {
              locale,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              proposal,
              ready,
              quiet: settings.quiet,
            }
          : null,
      channels: t.notifications.channels,
      online,
    });
  }, [
    user,
    flags,
    stopped,
    profile?.onboardingCompletedAt,
    settings,
    kinds,
    plan,
    workouts,
    checkins,
    review,
    openedReviewWeek,
    dismissedWeek,
    dayStartMinute,
    today,
    online,
    t,
    locale,
  ]);

  useEffect(() => {
    run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => subscription.remove();
  }, [run]);
}
