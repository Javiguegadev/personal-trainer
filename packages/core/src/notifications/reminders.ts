import {
  NOTIFICATION_RULES,
  type DailyCheckin,
  type NotificationKind,
  type NotificationSettings,
  type NotificationTarget,
  type QuietHours,
  type ReminderKind,
  type SafetyFlag,
} from '@pt/contracts';
import { addDays, weekStartOf } from '../dates';
import { reviewWeekToShow } from '../review/review';

const DAY_MINUTES = 24 * 60;

/**
 * Whether a kind may reach this person (spec 034 AC16): with an eating-disorder signal only the
 * professional's proposal, because a person sent it; with a pregnancy there is no review to open.
 */
export function notificationAllowed(kind: NotificationKind, flags: readonly SafetyFlag[]): boolean {
  if (flags.includes('ed_soft_stop')) return kind === 'proposal';
  return !(kind === 'review' && flags.includes('pregnancy'));
}

/** The quiet hours may cross midnight; their end is outside them. */
export function inQuietHours(minute: number, quiet: QuietHours | null): boolean {
  if (!quiet) return false;
  const { startMinute, endMinute } = quiet;
  return startMinute < endMinute
    ? minute >= startMinute && minute < endMinute
    : minute >= startMinute || minute < endMinute;
}

/**
 * The days whose check-in needs no reminder: the user answered something. A night read from the phone's
 * health store is not an answer.
 */
export function answeredCheckinDates(
  checkins: readonly Pick<
    DailyCheckin,
    'localDate' | 'sleepMinutes' | 'stress' | 'workShift' | 'source'
  >[],
): string[] {
  return checkins
    .filter(
      (c) =>
        c.stress !== null ||
        c.workShift !== null ||
        (c.sleepMinutes !== null && c.source === 'manual'),
    )
    .map((c) => c.localDate);
}

/** Whether Today shows "¿Quieres que te avise?" (AC4). */
export function offersNotifications(input: {
  /** Different days with the app open on this device. */
  openedDays: number;
  /** A professional was linked since the card could last show. */
  newLink: boolean;
  /** A kind was turned on at some time. */
  everOn: boolean;
  /** "Ahora no", or the card already led to the screen. */
  dismissed: boolean;
  flags: readonly SafetyFlag[];
}): boolean {
  if (input.everOn || input.dismissed) return false;
  if (input.newLink) return true;
  return (
    input.openedDays >= NOTIFICATION_RULES.offerAfterDays && !input.flags.includes('ed_soft_stop')
  );
}

export interface ReminderInput {
  settings: NotificationSettings;
  /** The phone's wall clock. */
  now: { date: string; minute: number };
  /** "Mi día empieza a las" (spec 010 AC6). */
  dayStartMinute: number;
  flags: readonly SafetyFlag[];
  /** The local date of the onboarding, from which the first review counts. */
  onboardedOn: string;
  /** The Monday of the reviewed week whose review was already opened. */
  openedReviewWeek: string | null;
  sessions: readonly { localDate: string; startMinute: number | null; done: boolean }[];
  /** The days with an answered check-in (`answeredCheckinDates`). */
  checkinDates: readonly string[];
}

/** One notification to schedule, at a wall-clock time of the phone. */
export interface Reminder {
  kind: ReminderKind;
  date: string;
  minute: number;
  target: NotificationTarget;
  /** Of a session: the time its text says. */
  startMinute?: number;
}

function reviewReminders(input: ReminderInput): Reminder[] {
  // Before the user's day starts, their Monday has not begun and the review is not there yet.
  const minute = Math.max(input.settings.reviewMinute, input.dayStartMinute);
  const thisWeek = weekStartOf(input.now.date);
  return Array.from({ length: NOTIFICATION_RULES.reviewWeeks + 1 }, (_, week) =>
    addDays(thisWeek, week * 7),
  ).flatMap((monday) => {
    const { weekStart } = reviewWeekToShow({
      today: monday,
      onboardedOn: input.onboardedOn,
      flags: input.flags,
    });
    return weekStart === null || weekStart === input.openedReviewWeek
      ? []
      : [{ kind: 'review' as const, date: monday, minute, target: { kind: 'review' as const } }];
  });
}

function checkinReminders(input: ReminderInput): Reminder[] {
  const minute = input.settings.checkinMinute;
  return Array.from({ length: NOTIFICATION_RULES.checkinDays }, (_, day) =>
    addDays(input.now.date, day),
  ).flatMap((date) => {
    const own = minute < input.dayStartMinute ? addDays(date, -1) : date;
    return input.checkinDates.includes(own)
      ? []
      : [
          {
            kind: 'checkin' as const,
            date,
            minute,
            target: { kind: 'checkin' as const, date: own },
          },
        ];
  });
}

function sessionReminders(input: ReminderInput): Reminder[] {
  const last = addDays(input.now.date, NOTIFICATION_RULES.sessionDays - 1);
  const sessions = input.sessions
    .flatMap((s) =>
      s.startMinute === null || s.done || s.localDate < input.now.date || s.localDate > last
        ? []
        : [{ localDate: s.localDate, startMinute: s.startMinute }],
    )
    .sort((a, b) => a.localDate.localeCompare(b.localDate) || a.startMinute - b.startMinute);
  const reminders: Reminder[] = [];
  let previousDate = '';
  let previousStart = 0;
  for (const { localDate, startMinute } of sessions) {
    // Counted from the last one that got a reminder, so a third session later gets its own.
    if (
      previousDate === localDate &&
      startMinute - previousStart <= NOTIFICATION_RULES.sessionGapMinutes
    ) {
      continue;
    }
    previousDate = localDate;
    previousStart = startMinute;
    const minute = startMinute - input.settings.sessionLeadMinutes;
    reminders.push({
      kind: 'session',
      date: minute < 0 ? addDays(localDate, -1) : localDate,
      minute: (minute + DAY_MINUTES) % DAY_MINUTES,
      target: { kind: 'session', date: localDate },
      startMinute,
    });
  }
  return reminders;
}

const PLANNERS: Record<ReminderKind, (input: ReminderInput) => Reminder[]> = {
  review: reviewReminders,
  session: sessionReminders,
  checkin: checkinReminders,
};

/**
 * The notifications the phone should have scheduled now (spec 034 AC5–AC8), soonest first: the app
 * replaces its list with this one whenever something changes. Nothing past, inside the quiet hours or
 * more than a few days ahead, so somebody who leaves the app stops hearing from it.
 */
export function planReminders(input: ReminderInput): Reminder[] {
  const { now, settings, flags } = input;
  let reviews = 0;
  return (Object.keys(PLANNERS) as ReminderKind[])
    .filter((kind) => settings.kinds[kind] && notificationAllowed(kind, flags))
    .flatMap((kind) => PLANNERS[kind](input))
    .filter(
      (r) =>
        (r.date > now.date || (r.date === now.date && r.minute > now.minute)) &&
        !inQuietHours(r.minute, settings.quiet),
    )
    .filter((r) => r.kind !== 'review' || ++reviews <= NOTIFICATION_RULES.reviewWeeks)
    .sort((a, b) => a.date.localeCompare(b.date) || a.minute - b.minute)
    .slice(0, NOTIFICATION_RULES.scheduledMax);
}
