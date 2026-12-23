import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_RULES,
  type NotificationKind,
  type NotificationSettings,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  answeredCheckinDates,
  inQuietHours,
  notificationAllowed,
  offersNotifications,
  planReminders,
  type ReminderInput,
} from './reminders';

/** A Wednesday. */
const TODAY = '2026-12-23';

const settings = (
  on: NotificationKind[],
  over: Partial<NotificationSettings> = {},
): NotificationSettings => ({
  ...DEFAULT_NOTIFICATION_SETTINGS,
  kinds: {
    ...DEFAULT_NOTIFICATION_SETTINGS.kinds,
    ...Object.fromEntries(on.map((kind) => [kind, true])),
  },
  ...over,
});

const input = (over: Partial<ReminderInput> = {}): ReminderInput => ({
  settings: settings(['review', 'session', 'checkin']),
  now: { date: TODAY, minute: 12 * 60 },
  dayStartMinute: 0,
  flags: [],
  onboardedOn: '2026-10-01',
  openedReviewWeek: null,
  sessions: [],
  checkinDates: [],
  ...over,
});

const session = (localDate: string, startMinute: number | null, done = false) => ({
  localDate,
  startMinute,
  done,
});

const when = (over: Partial<ReminderInput>) =>
  planReminders(input(over)).map((r) => `${r.kind} ${r.date} ${r.minute}`);

describe('planReminders: the review (spec 034 AC5)', () => {
  const only = { settings: settings(['review']) };

  it('is planned for the next four Mondays', () => {
    expect(when(only)).toEqual([
      'review 2026-12-28 540',
      'review 2027-01-04 540',
      'review 2027-01-11 540',
      'review 2027-01-18 540',
    ]);
  });

  it('waits for the first review, and skips one already opened', () => {
    // 21 days after 12 December is Saturday 2 January: the first review is on Monday 4.
    expect(when({ ...only, onboardedOn: '2026-12-12' })[0]).toBe('review 2027-01-04 540');
    const monday = { date: '2026-12-28', minute: 8 * 60 };
    expect(when({ ...only, now: monday })[0]).toBe('review 2026-12-28 540');
    expect(when({ ...only, now: monday, openedReviewWeek: '2026-12-21' })[0]).toBe(
      'review 2027-01-04 540',
    );
  });

  it('waits for the start of the user’s Monday', () => {
    const early = settings(['review'], { reviewMinute: 120, quiet: null });
    expect(when({ settings: early, dayStartMinute: 240 })[0]).toBe('review 2026-12-28 240');
  });
});

describe('planReminders: the check-in (spec 034 AC5, AC6, AC8)', () => {
  const only = { settings: settings(['checkin']) };

  it('covers the next seven days, without the ones answered or past', () => {
    expect(when({ ...only, now: { date: TODAY, minute: 480 } })).toHaveLength(7);
    // Past nine: today is gone.
    expect(when(only)[0]).toBe('checkin 2026-12-24 540');
    expect(when({ ...only, checkinDates: ['2026-12-24'] })[0]).toBe('checkin 2026-12-25 540');
  });

  it('asks about the user’s own day when it starts after midnight', () => {
    const night = settings(['checkin'], { checkinMinute: 120, quiet: null });
    const [first] = planReminders(input({ settings: night, dayStartMinute: 240 }));
    // 2:00 of Thursday still belongs to Wednesday.
    expect(first).toEqual({
      kind: 'checkin',
      date: '2026-12-24',
      minute: 120,
      target: { kind: 'checkin', date: TODAY },
    });
    expect(
      planReminders(input({ settings: night, dayStartMinute: 240, checkinDates: [TODAY] }))[0]
        ?.date,
    ).toBe('2026-12-25');
  });
});

describe('planReminders: sessions (spec 034 AC5–AC7)', () => {
  const only = { settings: settings(['session']) };

  it('fires before a session with a time, and says that time', () => {
    expect(planReminders(input({ ...only, sessions: [session(TODAY, 18 * 60)] }))).toEqual([
      {
        kind: 'session',
        date: TODAY,
        minute: 17 * 60,
        target: { kind: 'session', date: TODAY },
        startMinute: 18 * 60,
      },
    ]);
  });

  it('skips one without a time, done, already too close or too far ahead', () => {
    const sessions = [
      session('2026-12-24', null),
      session('2026-12-24', 1080, true),
      session(TODAY, 12 * 60 + 30),
      session('2027-01-06', 1080),
    ];
    expect(when({ ...only, sessions })).toEqual([]);
    expect(when({ ...only, sessions: [session('2027-01-05', 1080)] })).toHaveLength(1);
  });

  it('gives one reminder for sessions within an hour, and two for later ones', () => {
    const sessions = [
      session('2026-12-24', 1120),
      session('2026-12-24', 1080),
      session('2026-12-24', 1200),
    ];
    expect(when({ ...only, sessions })).toEqual([
      'session 2026-12-24 1020',
      'session 2026-12-24 1140',
    ]);
  });

  it('may fall on the day before', () => {
    const late = settings(['session'], { quiet: null });
    expect(when({ settings: late, sessions: [session('2026-12-25', 30)] })).toEqual([
      'session 2026-12-24 1410',
    ]);
  });
});

describe('planReminders: limits', () => {
  it('plans nothing inside the quiet hours (AC7)', () => {
    const early = settings(['checkin', 'session'], { checkinMinute: 420 });
    expect(when({ settings: early, sessions: [session('2026-12-24', 480)] })).toEqual([]);
    // Seven days from today, whose 7:00 is past.
    expect(when({ settings: { ...early, quiet: null } })).toHaveLength(6);
  });

  it('is sorted, capped and stable (AC5)', () => {
    const sessions = Array.from({ length: 14 }, (_, day) =>
      [600, 720, 840, 960].map((m) => session(`2026-12-${String(18 + day).padStart(2, '0')}`, m)),
    ).flat();
    const list = when({ sessions });
    expect(list).toHaveLength(NOTIFICATION_RULES.scheduledMax);
    expect(when({ sessions: [...sessions].reverse() })).toEqual(list);
    const keys = planReminders(input({ sessions })).map((r) => `${r.date} ${1e4 + r.minute}`);
    expect(keys).toEqual([...keys].sort());
  });

  it('plans only the kinds that are on', () => {
    expect(when({ settings: settings(['proposal', 'ready']) })).toEqual([]);
  });

  it('plans nothing with ed_soft_stop, and no review with a pregnancy (AC16)', () => {
    const sessions = [session('2026-12-24', 1080)];
    expect(when({ sessions, flags: ['ed_soft_stop'] })).toEqual([]);
    const pregnant = when({ sessions, flags: ['pregnancy'] });
    expect(pregnant.some((r) => r.startsWith('review'))).toBe(false);
    // Six check-ins (today’s 9:00 is past) and the session.
    expect(pregnant).toHaveLength(7);
  });
});

describe('notificationAllowed (spec 034 AC16)', () => {
  it('leaves only the professional’s proposal with ed_soft_stop', () => {
    const kinds: NotificationKind[] = ['review', 'session', 'checkin', 'proposal', 'ready'];
    expect(kinds.filter((k) => notificationAllowed(k, ['ed_soft_stop']))).toEqual(['proposal']);
    expect(kinds.filter((k) => notificationAllowed(k, ['pregnancy']))).not.toContain('review');
    expect(kinds.every((k) => notificationAllowed(k, ['teen_limited']))).toBe(true);
  });
});

describe('inQuietHours', () => {
  it('reads hours that cross midnight, the end left out', () => {
    const night = { startMinute: 1320, endMinute: 480 };
    expect([1319, 1320, 0, 479, 480].map((m) => inQuietHours(m, night))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
    const nap = { startMinute: 840, endMinute: 960 };
    expect([839, 840, 959, 960].map((m) => inQuietHours(m, nap))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(inQuietHours(0, null)).toBe(false);
  });
});

describe('answeredCheckinDates (AC6)', () => {
  it('counts what the user answered, not an imported night alone', () => {
    const row = { sleepMinutes: null, stress: null, workShift: null, source: 'manual' as const };
    expect(
      answeredCheckinDates([
        { ...row, localDate: '2026-12-20', sleepMinutes: 420, source: 'health_import' },
        { ...row, localDate: '2026-12-21', sleepMinutes: 420 },
        { ...row, localDate: '2026-12-22', stress: 'low', source: 'health_import' },
        { ...row, localDate: '2026-12-23' },
      ]),
    ).toEqual(['2026-12-21', '2026-12-22']);
  });
});

describe('offersNotifications (AC4)', () => {
  const base = { openedDays: 3, newLink: false, everOn: false, dismissed: false, flags: [] };

  it('offers after three days or with a new link, once', () => {
    expect(offersNotifications(base)).toBe(true);
    expect(offersNotifications({ ...base, openedDays: 2 })).toBe(false);
    expect(offersNotifications({ ...base, openedDays: 1, newLink: true })).toBe(true);
    expect(offersNotifications({ ...base, newLink: true, dismissed: true })).toBe(false);
    expect(offersNotifications({ ...base, everOn: true })).toBe(false);
  });

  it('only for a link with ed_soft_stop', () => {
    const flags = ['ed_soft_stop' as const];
    expect(offersNotifications({ ...base, flags })).toBe(false);
    expect(offersNotifications({ ...base, flags, newLink: true })).toBe(true);
  });
});
