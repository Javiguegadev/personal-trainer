import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  ExportedPushDeviceSchema,
  NotificationKindSchema,
  NotificationSettingsSchema,
  NotificationTargetSchema,
  PushDevicePutSchema,
  SUGGESTED_NOTIFICATION_KINDS,
} from './notifications';

const device = {
  token: 'ExponentPushToken[abc123]',
  platform: 'ios',
  locale: 'es',
  timeZone: 'Europe/Madrid',
  proposal: true,
  ready: false,
  quiet: { startMinute: 1320, endMinute: 480 },
};

describe('notification settings (spec 034 AC1)', () => {
  it('start with every kind off, and suggest all but the check-in', () => {
    const settings = NotificationSettingsSchema.parse(DEFAULT_NOTIFICATION_SETTINGS);
    expect(Object.values(settings.kinds)).not.toContain(true);
    expect(
      NotificationKindSchema.options.filter((k) => !SUGGESTED_NOTIFICATION_KINDS.includes(k)),
    ).toEqual(['checkin']);
  });

  it('take only the listed minutes before a session, and quiet hours that last', () => {
    const settings = DEFAULT_NOTIFICATION_SETTINGS;
    const ok = (over: object) =>
      NotificationSettingsSchema.safeParse({ ...settings, ...over }).success;
    expect(ok({ sessionLeadMinutes: 120, quiet: null })).toBe(true);
    expect(ok({ sessionLeadMinutes: 45 })).toBe(false);
    expect(ok({ quiet: { startMinute: 60, endMinute: 60 } })).toBe(false);
    expect(ok({ reviewMinute: 1440 })).toBe(false);
  });
});

describe('push devices (spec 034 AC9, AC17)', () => {
  it('accept an Expo token, a real time zone and at least one kind', () => {
    const ok = (over: object) => PushDevicePutSchema.safeParse({ ...device, ...over }).success;
    expect(ok({})).toBe(true);
    expect(ok({ quiet: null, token: 'ExpoPushToken[x]' })).toBe(true);
    expect(ok({ token: 'abc123' })).toBe(false);
    expect(ok({ timeZone: 'Mars/Base' })).toBe(false);
    expect(ok({ proposal: false })).toBe(false);
  });

  it('are exported without the token', () => {
    const at = '2026-12-23T10:00:00.000Z';
    const exported = ExportedPushDeviceSchema.parse({ ...device, createdAt: at, updatedAt: at });
    expect(exported).not.toHaveProperty('token');
  });
});

describe('notification targets (spec 034 AC13)', () => {
  it('carry the kind and an id or a date, nothing else', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(NotificationTargetSchema.parse({ kind: 'proposal', id, name: 'Ana' })).toEqual({
      kind: 'proposal',
      id,
    });
    expect(NotificationTargetSchema.safeParse({ kind: 'session' }).success).toBe(false);
    expect(
      NotificationTargetSchema.safeParse({ kind: 'checkin', date: '2026-12-24' }).success,
    ).toBe(true);
  });
});
