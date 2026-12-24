import { DEFAULT_NOTIFICATION_SETTINGS } from '@pt/contracts';
import { messages } from '@pt/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationPermission, NotificationSource, ScheduledNotice } from './types';

const memory = new Map<string, string>();
vi.mock('../storage', () => ({
  storage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  },
}));

const phone = {
  permission: 'granted' as NotificationPermission,
  scheduled: new Map<string, ScheduledNotice>(),
  writes: 0,
  token: 'ExponentPushToken[a]',
  dropped: 0,
};
const source: NotificationSource = {
  platform: 'android',
  pushes: true,
  permission: async () => phone.permission,
  request: async () => phone.permission,
  setChannels: async () => undefined,
  scheduledIds: async () => [...phone.scheduled.keys()],
  schedule: async (notice) => {
    phone.writes += 1;
    phone.scheduled.set(notice.id, notice);
  },
  cancel: async (ids) => ids.forEach((id) => phone.scheduled.delete(id)),
  pushToken: async () => phone.token,
  dropPushToken: async () => {
    phone.dropped += 1;
  },
  onOpened: () => undefined,
  onForeground: () => undefined,
  openSettings: async () => undefined,
};
vi.mock('./source', () => ({ loadNotificationSource: () => Promise.resolve(source) }));

const state = await import('./state');
const { setPushApi, stopNotifications, syncNotifications } = await import('./sync');
const { showsInForeground, targetOf, toNotices } = await import('./notices');

const ID = '00000000-0000-4000-8000-000000000001';
const texts = messages.es.notifications.texts;
const api = { savePushDevice: vi.fn(), deletePushDevice: vi.fn() };
const device = {
  locale: 'es' as const,
  timeZone: 'Europe/Madrid',
  proposal: true,
  ready: false,
  quiet: null,
};
const notice = (id: string): ScheduledNotice => ({
  id,
  title: 't',
  body: 'b',
  at: 1,
  target: { kind: 'review' },
});
const sync = (over: Partial<Parameters<typeof syncNotifications>[0]> = {}) =>
  syncNotifications({
    user: 'ana',
    notices: [],
    device: null,
    channels: messages.es.notifications.channels,
    online: true,
    ...over,
  });

beforeEach(() => {
  memory.clear();
  phone.permission = 'granted';
  phone.scheduled.clear();
  phone.writes = 0;
  phone.token = 'ExponentPushToken[a]';
  phone.dropped = 0;
  api.savePushDevice.mockReset().mockResolvedValue(undefined);
  api.deletePushDevice.mockReset().mockResolvedValue(undefined);
  setPushApi(api);
  state.setNotificationUser(null);
  state.setNotificationUser('ana');
});

describe('the scheduled notices (spec 034 AC3, AC6)', () => {
  it('become exactly the new list, and an equal one is left alone', async () => {
    await sync({ notices: [notice('a'), notice('b')] });
    await sync({ notices: [notice('b'), notice('c')] });
    expect([...phone.scheduled.keys()]).toEqual(['b', 'c']);
    expect(phone.writes).toBe(3);
  });

  it('go when the permission goes, and the registration too', async () => {
    await sync({ notices: [notice('a')], device });
    phone.permission = 'denied';
    await sync({ notices: [notice('a')], device });
    expect(phone.scheduled.size).toBe(0);
    expect(api.deletePushDevice).toHaveBeenCalledWith({ token: phone.token });
    expect(state.getNotificationState().registration).toBeNull();
  });

  it('are the last list asked for when several come at once', async () => {
    await Promise.all(['a', 'b', 'c'].map((id) => sync({ notices: [notice(id)] })));
    expect([...phone.scheduled.keys()]).toEqual(['c']);
  });
});

describe('the push registration (spec 034 AC9, AC17)', () => {
  it('is sent once, and again after a change', async () => {
    await sync({ device });
    await sync({ device });
    expect(api.savePushDevice).toHaveBeenCalledTimes(1);
    expect(api.savePushDevice).toHaveBeenCalledWith({
      ...device,
      token: phone.token,
      platform: 'android',
    });
    await sync({ device: { ...device, ready: true } });
    expect(api.savePushDevice).toHaveBeenCalledTimes(2);
    await sync();
    expect(api.deletePushDevice).toHaveBeenCalledTimes(1);
    await sync();
    expect(api.deletePushDevice).toHaveBeenCalledTimes(1);
  });

  it('waits for a connection and is tried again after a failure', async () => {
    await sync({ device, online: false });
    expect(api.savePushDevice).not.toHaveBeenCalled();
    api.savePushDevice.mockRejectedValueOnce(new Error('503'));
    await sync({ device });
    expect(state.getNotificationState().registration).toBeNull();
    await sync({ device });
    expect(state.getNotificationState().registration?.token).toBe(phone.token);
  });

  it('is removed on sign-out with everything scheduled', async () => {
    await sync({ notices: [notice('a')], device });
    await stopNotifications();
    expect(phone.scheduled.size).toBe(0);
    expect(api.deletePushDevice).toHaveBeenCalledWith({ token: phone.token });
    expect(phone.dropped).toBe(0);
  });

  it('drops the phone’s token when the API cannot be reached', async () => {
    await sync({ device });
    api.deletePushDevice.mockRejectedValue(new Error('offline'));
    await stopNotifications();
    expect(phone.dropped).toBe(1);
  });
});

describe('the device state', () => {
  it('is one copy per account, read field by field', () => {
    state.setNotificationKinds(['review'], true);
    state.recordOpenedReview('2026-12-21');
    state.recordOpenedReview('2026-12-14');
    state.setNotificationUser('leo');
    expect(state.getNotificationState().settings).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
    state.setNotificationUser('ana');
    expect(state.getNotificationState()).toMatchObject({
      everOn: true,
      openedReviewWeek: '2026-12-21',
      settings: { kinds: { review: true, checkin: false } },
    });
    const key = [...memory.keys()].find((k) => k.endsWith('ana'))!;
    memory.set(key, JSON.stringify({ everOn: true, settings: { kinds: 1 }, openedDays: ['x'] }));
    state.setNotificationUser(null);
    state.setNotificationUser('ana');
    expect(state.getNotificationState()).toMatchObject({
      everOn: true,
      openedDays: [],
      settings: DEFAULT_NOTIFICATION_SETTINGS,
    });
  });

  it('counts three different days for the card (AC4)', () => {
    for (const day of ['2026-12-20', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']) {
      state.recordOpenedDay(day);
    }
    expect(state.getNotificationState().openedDays).toHaveLength(3);
  });
});

describe('the notices (spec 034 AC8, AC13, AC15)', () => {
  const session = {
    kind: 'session' as const,
    date: '2026-12-24',
    minute: 1020,
    target: { kind: 'session' as const, date: '2026-12-24' },
    startMinute: 1080,
  };

  it('say the start time, at the local time of the phone', () => {
    const [first] = toNotices([session], texts, 'es');
    expect(first?.body).toBe('Hoy tienes un entreno a las 18:00.');
    expect(first?.at).toBe(new Date(2026, 11, 24, 17, 0).getTime());
    const [later] = toNotices([{ ...session, startMinute: 1140 }], texts, 'es');
    expect(later?.id).not.toBe(first?.id);
  });

  it('show on screen unless it is `ready` or its own screen', () => {
    const data = (target: unknown) => ({ target });
    expect(showsInForeground(data({ kind: 'review' }), '/')).toBe(true);
    expect(showsInForeground(data({ kind: 'review' }), '/review')).toBe(false);
    expect(showsInForeground(data({ kind: 'ready', id: ID }), '/')).toBe(false);
    expect(showsInForeground(data({ kind: 'proposal', id: ID }), `/settings/proposal/${ID}`)).toBe(
      false,
    );
    expect(targetOf({ target: { kind: 'other' } })).toBeNull();
    expect(targetOf(undefined)).toBeNull();
  });
});
