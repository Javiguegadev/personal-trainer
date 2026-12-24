import { describe, expect, it } from 'vitest';
import { createExpoPush, type PushMessage } from './client';

const TOKEN = 'ExponentPushToken[secret-device]';
const message: PushMessage = {
  to: TOKEN,
  title: 'Personal Trainer',
  body: 'Hola',
  data: {},
  channelId: 'notices',
  sound: 'default',
  interruptionLevel: 'active',
};

function setup(answer: () => Response) {
  const requests: { url: string; headers: Headers; body: unknown }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({
      url,
      headers: new Headers(init.headers),
      body: JSON.parse(init.body as string),
    });
    return answer();
  }) as typeof fetch;
  return { push: createExpoPush('expo-access', { fetch: fetchImpl }), requests };
}

describe('Expo push service (spec 034 AC10, AC12)', () => {
  it('sends with the access token and reads one ticket per message', async () => {
    const { push, requests } = setup(() =>
      Response.json({
        data: [
          { status: 'ok', id: 'ticket-1' },
          {
            status: 'error',
            message: `"${TOKEN}" is not a registered push notification recipient`,
            details: { error: 'DeviceNotRegistered' },
          },
          { status: 'error', message: 'no details' },
        ],
      }),
    );
    expect(await push.send([message, message, message])).toEqual([
      { ticketId: 'ticket-1' },
      { error: 'DeviceNotRegistered' },
      { error: 'unknown' },
    ]);
    expect(requests[0]?.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer expo-access');
    expect(requests[0]?.body).toEqual([message, message, message]);
  });

  it('reads the receipts there are', async () => {
    const { push, requests } = setup(() =>
      Response.json({
        data: { a: { status: 'ok' }, b: { status: 'error', details: { error: 'MessageTooBig' } } },
      }),
    );
    expect([...(await push.receipts(['a', 'b', 'c']))]).toEqual([
      ['a', null],
      ['b', 'MessageTooBig'],
    ]);
    expect(requests[0]?.body).toEqual({ ids: ['a', 'b', 'c'] });
  });

  it('asks nothing without messages or tickets', async () => {
    const { push, requests } = setup(() => Response.json({}));
    expect(await push.send([])).toEqual([]);
    expect((await push.receipts([])).size).toBe(0);
    expect(requests).toEqual([]);
  });

  it('throws without the token of the device in the message', async () => {
    const answers = [
      () => new Response(`bad ${TOKEN}`, { status: 400 }),
      () => Response.json({ errors: [{ message: TOKEN }] }),
      () => Response.json({ data: [] }),
    ];
    for (const answer of answers) {
      const error = await setup(answer)
        .push.send([message])
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toContain('secret-device');
    }
  });
});
