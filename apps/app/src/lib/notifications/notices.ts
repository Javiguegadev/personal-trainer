import { NotificationTargetSchema, type NotificationTarget } from '@pt/contracts';
import { formatMinuteOfDay, type Reminder } from '@pt/core';
import { format, type Locale, type Messages } from '@pt/i18n';
import type { ScheduledNotice } from './types';

/** The moment of a wall-clock time in the phone's zone now (AC8). */
function epochOf(date: string, minute: number): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(year, month - 1, day, Math.floor(minute / 60), minute % 60).getTime();
}

/**
 * The reminders of `planReminders` with their text. The id names all that makes a notice different, so
 * another time zone, language or start time replaces it and an equal one is left alone (AC6).
 */
export function toNotices(
  reminders: readonly Reminder[],
  texts: Messages['notifications']['texts'],
  locale: Locale,
): ScheduledNotice[] {
  return reminders.map(({ kind, date, minute, target, startMinute }) => {
    const at = epochOf(date, minute);
    const time = startMinute === undefined ? '' : formatMinuteOfDay(startMinute, locale);
    const day = 'date' in target ? target.date : '';
    return {
      id: [kind, at, day, time, locale].join('|'),
      title: texts.title,
      body: format(texts[kind], { time }),
      at,
      target,
    };
  });
}

/** The target a notice carries, or null for anything else. */
export function targetOf(data: unknown): NotificationTarget | null {
  const target = data && typeof data === 'object' && 'target' in data ? data.target : null;
  const parsed = NotificationTargetSchema.safeParse(target);
  return parsed.success ? parsed.data : null;
}

/** The screen of a target (AC14); a finished job's depends on its kind, which only the API knows. */
export function targetPath(target: Exclude<NotificationTarget, { kind: 'ready' }>) {
  switch (target.kind) {
    case 'review':
      return '/review' as const;
    case 'session':
      return `/day/${target.date}` as const;
    case 'checkin':
      return `/checkin/${target.date}` as const;
    case 'proposal':
      return `/settings/proposal/${target.id}` as const;
  }
}

/** With the app on screen (AC15): never `ready`, which the app already follows, nor the open screen. */
export function showsInForeground(data: unknown, currentPath: string): boolean {
  const target = targetOf(data);
  return target !== null && target.kind !== 'ready' && targetPath(target) !== currentPath;
}
