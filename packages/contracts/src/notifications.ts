import { z } from 'zod';
import { TimeZoneSchema } from './memory';
import { IsoDateSchema, LocaleSchema, MinuteOfDaySchema } from './profile';

/**
 * Notifications (spec 034). What has a time (`review`, `session`, `checkin`) is scheduled on the phone, with
 * settings that never leave it; what happens on the server (`proposal`, `ready`) is pushed to the devices
 * registered here. No text carries a name, a body or food number, or a streak.
 */
export const NOTIFICATION_RULES = {
  /** Reminders planned ahead each time the app opens: somebody who leaves the app stops getting them. */
  checkinDays: 7,
  reviewWeeks: 4,
  sessionDays: 14,
  /** iOS keeps 64 scheduled notifications per app. */
  scheduledMax: 40,
  /** Sessions that start this close together give one reminder (AC7). */
  sessionGapMinutes: 60,
  /** Different days with the app open before Today offers the notices (AC4). */
  offerAfterDays: 3,
  /** Devices per user; the oldest goes. */
  devicesMax: 5,
  /** A device not refreshed for this long is deleted by the daily cron. */
  deviceStaleDays: 90,
  /** At most one proposal push per client in this time (AC10). */
  proposalPushMinutes: 60,
} as const;

/**
 * Android's channels, created by the app and named by the API's pushes. A channel decides its own sound, so
 * a push inside the quiet hours needs one of its own.
 */
export const NOTIFICATION_CHANNELS = {
  reminders: 'reminders',
  notices: 'notices',
  quiet: 'notices-quiet',
} as const;

/** The reminders the phone schedules by itself. */
export const ReminderKindSchema = z.enum(['review', 'session', 'checkin']);
export type ReminderKind = z.infer<typeof ReminderKindSchema>;

/** The notices the API pushes. */
export const PushKindSchema = z.enum(['proposal', 'ready']);
export type PushKind = z.infer<typeof PushKindSchema>;

export const NotificationKindSchema = z.enum([
  ...ReminderKindSchema.options,
  ...PushKindSchema.options,
]);
export type NotificationKind = z.infer<typeof NotificationKindSchema>;

/** Minutes of the user's day; it may cross midnight (22:00 to 8:00). */
export const QuietHoursSchema = z
  .object({ startMinute: MinuteOfDaySchema, endMinute: MinuteOfDaySchema })
  .refine((quiet) => quiet.startMinute !== quiet.endMinute, { error: 'quiet_hours_empty' });
export type QuietHours = z.infer<typeof QuietHoursSchema>;

/** Minutes before a planned session. */
export const SESSION_LEAD_MINUTES = [30, 60, 120] as const;
export const SessionLeadSchema = z.literal(SESSION_LEAD_MINUTES);
export type SessionLead = z.infer<typeof SessionLeadSchema>;

/** What "Notificaciones" keeps on the device, one copy per account. */
export const NotificationSettingsSchema = z.object({
  kinds: z.record(NotificationKindSchema, z.boolean()),
  reviewMinute: MinuteOfDaySchema,
  checkinMinute: MinuteOfDaySchema,
  sessionLeadMinutes: SessionLeadSchema,
  /** Null: turned off. */
  quiet: QuietHoursSchema.nullable(),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

/** Every kind starts off: turning on the first one asks for the phone's permission (AC2). */
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  kinds: { review: false, session: false, checkin: false, proposal: false, ready: false },
  reviewMinute: 9 * 60,
  checkinMinute: 9 * 60,
  sessionLeadMinutes: 60,
  quiet: { startMinute: 22 * 60, endMinute: 8 * 60 },
};

/**
 * What "Elegir avisos" suggests. The check-in, the only daily reminder, starts off (decided by the human on
 * 2026-12-23).
 */
export const SUGGESTED_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'review',
  'session',
  'proposal',
  'ready',
];

/** Where a notice leads: all it carries besides its fixed text (AC13, AC14). */
export const NotificationTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('review') }),
  z.object({ kind: z.literal('session'), date: IsoDateSchema }),
  z.object({ kind: z.literal('checkin'), date: IsoDateSchema }),
  z.object({ kind: z.literal('proposal'), id: z.uuid() }),
  z.object({ kind: z.literal('ready'), id: z.uuid() }),
]);
export type NotificationTarget = z.infer<typeof NotificationTargetSchema>;

// ── The devices the API pushes to ─────────────────────────────────────────────────────────────────

export const PushPlatformSchema = z.enum(['ios', 'android']);
export type PushPlatform = z.infer<typeof PushPlatformSchema>;

/** A credential: whoever has it can write to that phone. Never returned, exported or logged. */
export const PushTokenSchema = z
  .string()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[^\]\s]+\]$/);

/** `PUT /me/push-device`: this phone, with at least one pushed kind on (AC9). */
export const PushDevicePutSchema = z
  .object({
    token: PushTokenSchema,
    platform: PushPlatformSchema,
    locale: LocaleSchema,
    timeZone: TimeZoneSchema,
    proposal: z.boolean(),
    ready: z.boolean(),
    quiet: QuietHoursSchema.nullable(),
  })
  .refine((device) => device.proposal || device.ready, { error: 'no_kind' });
export type PushDevicePut = z.infer<typeof PushDevicePutSchema>;

/** `DELETE /me/push-device`. */
export const PushDeviceDeleteSchema = z.object({ token: PushTokenSchema });
export type PushDeviceDelete = z.infer<typeof PushDeviceDeleteSchema>;

const datetime = z.iso.datetime({ offset: true });

/** A device in "Descargar mis datos", without its token (AC17). */
export const ExportedPushDeviceSchema = z.object({
  platform: PushPlatformSchema,
  locale: LocaleSchema,
  timeZone: z.string(),
  proposal: z.boolean(),
  ready: z.boolean(),
  quiet: QuietHoursSchema.nullable(),
  createdAt: datetime,
  updatedAt: datetime,
});
export type ExportedPushDevice = z.infer<typeof ExportedPushDeviceSchema>;
