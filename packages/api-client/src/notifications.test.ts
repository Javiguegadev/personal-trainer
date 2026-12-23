import { CONSENT_VERSION, type PushDevicePut } from '@pt/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';
import { createMockApiClient } from './mock/backend';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { profileInput } from './test/fixtures';

const NOW = new Date('2026-12-23T10:00:00.000Z');
const device: PushDevicePut = {
  token: 'ExponentPushToken[phone]',
  platform: 'ios',
  locale: 'es',
  timeZone: 'Europe/Madrid',
  proposal: true,
  ready: false,
  quiet: { startMinute: 1320, endMinute: 480 },
};

/** Two accounts on one mock database, as two people on one phone. */
async function setup() {
  let email = 'ana@example.com';
  const api = createMockApiClient({
    getAccessToken: async () => mockAccessToken(mockUserFromEmail(email)),
    now: () => NOW,
  });
  const signIn = async (next: string) => {
    email = next;
    await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
    await api.updateProfile({ ...profileInput, today: '2026-12-23' });
  };
  await signIn(email);
  return { api, signIn, as: (next: string) => (email = next) };
}

describe('push devices on the mock (spec 034 AC9, AC17)', () => {
  it('stores one row per token and exports it without the token', async () => {
    const { api } = await setup();
    await api.savePushDevice(device);
    await api.savePushDevice({ ...device, ready: true });
    const at = NOW.toISOString();
    const [exported, ...others] = (await api.exportData()).pushDevices;
    expect(exported).toMatchObject({ platform: 'ios', ready: true, createdAt: at, updatedAt: at });
    expect(exported).not.toHaveProperty('token');
    expect(others).toEqual([]);
    await api.deletePushDevice({ token: device.token });
    expect((await api.exportData()).pushDevices).toEqual([]);
  });

  it('moves the token to the account that registers it', async () => {
    const { api, signIn, as } = await setup();
    await api.savePushDevice(device);
    await signIn('leo@example.com');
    await api.savePushDevice(device);
    expect((await api.exportData()).pushDevices).toHaveLength(1);
    as('ana@example.com');
    expect((await api.exportData()).pushDevices).toEqual([]);
  });

  it('refuses a device with no kind on', async () => {
    const { api } = await setup();
    await expect(api.savePushDevice({ ...device, proposal: false })).rejects.toMatchObject({
      code: 'validation_error',
    });
  });
});

describe('push devices on the real client', () => {
  it('sends the token in the body, never in the URL', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const api = createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl: fetchMock as unknown as typeof fetch,
      getAccessToken: async () => 'token',
    });
    await api.savePushDevice(device);
    await api.deletePushDevice({ token: device.token });
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url, init]) => [init.method, String(url)])).toEqual([
      ['PUT', 'http://api.test/me/push-device'],
      ['DELETE', 'http://api.test/me/push-device'],
    ]);
    expect(JSON.parse(calls[1]![1].body as string)).toEqual({ token: device.token });
  });
});
