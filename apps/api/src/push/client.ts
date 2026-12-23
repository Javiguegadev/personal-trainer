import { z } from 'zod';

const EXPO = 'https://exp.host/--/api/v2/push';
const TIMEOUT_MS = 10_000;
/** Ids in one receipts request (Expo takes 1000). */
const RECEIPTS_MAX = 300;

/** One push as Expo's service takes it. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  /** The Android channel, which decides its sound: the app creates it before registering. */
  channelId: string;
  /** Left out: no sound on iOS. */
  sound?: 'default';
  /** iOS: `passive` neither sounds nor lights the screen. */
  interruptionLevel: 'active' | 'passive';
}

/** What Expo says of one message: a ticket to ask about later, or an error code. */
export type PushTicket = { ticketId: string } | { error: string };

/** The code of a device that must not be written to again (spec 034 AC12). */
export const DEVICE_GONE = 'DeviceNotRegistered';

/** Expo's push service (spec 034 AC10–AC12). It throws when the service does not answer. */
export interface PushSender {
  /** One ticket per message, in the same order. */
  send(messages: readonly PushMessage[]): Promise<PushTicket[]>;
  /** The receipts there are, by ticket id: null when delivered, or the error code. */
  receipts(ticketIds: readonly string[]): Promise<Map<string, string | null>>;
}

// Expo's `message` may repeat the token, so only the code is ever read.
const outcome = {
  status: z.enum(['ok', 'error']),
  details: z.object({ error: z.string().optional() }).nullish().catch(null),
};
const TicketsSchema = z.object({
  data: z.array(z.object({ ...outcome, id: z.string().optional() })),
});
const ReceiptsSchema = z.object({ data: z.record(z.string(), z.object(outcome)) });

export function createExpoPush(
  accessToken: string,
  options: { fetch?: typeof fetch } = {},
): PushSender {
  const fetchImpl = options.fetch ?? fetch;

  async function post<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
    const res = await fetchImpl(`${EXPO}/${path}`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Expo push ${path} failed with HTTP ${res.status}`);
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new Error(`Expo push ${path} answered an unknown shape`);
    return parsed.data;
  }

  return {
    async send(messages) {
      if (messages.length === 0) return [];
      const { data } = await post('send', messages, TicketsSchema);
      if (data.length !== messages.length) throw new Error('Expo push send lost a ticket');
      return data.map((t) =>
        t.status === 'ok' && t.id ? { ticketId: t.id } : { error: t.details?.error ?? 'unknown' },
      );
    },

    async receipts(ticketIds) {
      const found = new Map<string, string | null>();
      for (let from = 0; from < ticketIds.length; from += RECEIPTS_MAX) {
        const ids = ticketIds.slice(from, from + RECEIPTS_MAX);
        const { data } = await post('getReceipts', { ids }, ReceiptsSchema);
        for (const [id, receipt] of Object.entries(data)) {
          found.set(id, receipt.status === 'ok' ? null : (receipt.details?.error ?? 'unknown'));
        }
      }
      return found;
    },
  };
}
