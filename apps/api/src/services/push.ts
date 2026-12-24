import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_RULES,
  type NotificationTarget,
  type PushKind,
} from '@pt/contracts';
import { inQuietHours, localMinuteOf, notificationAllowed } from '@pt/core';
import { messages } from '@pt/i18n';
import type { Deps, PushDevice } from '../deps';
import { DEVICE_GONE, type PushMessage, type PushSender } from '../push/client';

type PushDeps = Pick<Deps, 'store' | 'now' | 'monitor' | 'push'>;
type PushTarget = Extract<NotificationTarget, { kind: PushKind }>;

/** The fixed text of the kind and where it leads: nothing else ever leaves (AC13). */
export function pushMessage(device: PushDevice, target: PushTarget, now: Date): PushMessage {
  const texts = messages[device.locale].notifications.texts;
  const quiet = inQuietHours(localMinuteOf(now.toISOString(), device.timeZone), device.quiet);
  return {
    to: device.token,
    title: texts.title,
    body: texts[target.kind],
    data: { target },
    ...(quiet
      ? { channelId: NOTIFICATION_CHANNELS.quiet, interruptionLevel: 'passive' }
      : {
          channelId: NOTIFICATION_CHANNELS.notices,
          sound: 'default',
          interruptionLevel: 'active',
        }),
  };
}

/** The codes only: Expo's messages may repeat a token. */
function warn(deps: PushDeps, code: string) {
  deps.monitor.warning(`Expo push error: ${code}`, ['expo-push', code]);
}

/**
 * Reads the receipts of the devices' last push (AC12) and deletes the ones that no longer exist; returns
 * how many. `forget` also drops the tickets Expo knows nothing about: it keeps a receipt for a day.
 */
async function readReceipts(
  deps: PushDeps,
  push: PushSender,
  devices: readonly PushDevice[],
  forget: boolean,
): Promise<number> {
  const asked = devices.flatMap((d) =>
    d.lastTicketId ? [{ id: d.id, ticket: d.lastTicketId }] : [],
  );
  if (asked.length === 0) return 0;
  const receipts = await push.receipts(asked.map((a) => a.ticket));
  const gone: string[] = [];
  const read: string[] = [];
  for (const { id, ticket } of asked) {
    const error = receipts.get(ticket);
    if (error === DEVICE_GONE) gone.push(id);
    else if (error !== undefined || forget) read.push(id);
    if (error && error !== DEVICE_GONE) warn(deps, error);
  }
  await deps.store.setPushTickets(read.map((id) => ({ id, ticketId: null })));
  return deps.store.deletePushDevices(gone);
}

/**
 * Pushes a notice to the user's devices that have its kind on (spec 034 AC10, AC11), after the response
 * of whatever caused it. The safety flags are read again here (AC16). Never rejects.
 */
export async function pushNotice(
  deps: PushDeps,
  userId: string,
  target: PushTarget,
): Promise<void> {
  const { push, store } = deps;
  if (!push) return;
  const { kind } = target;
  try {
    const { profile } = await store.getMe(userId);
    if (!profile || !notificationAllowed(kind, profile.safetyFlags)) return;
    const known = await store.listPushDevices(userId);
    if (!known.some((d) => d[kind])) return;
    try {
      await readReceipts(deps, push, known, false);
    } catch (error) {
      // The receipts can wait for the cron; the notice cannot.
      report(deps, error, userId, kind);
    }

    const now = deps.now();
    const devices =
      kind === 'proposal'
        ? await store.claimProposalPush(
            userId,
            now,
            new Date(now.getTime() - NOTIFICATION_RULES.proposalPushMinutes * 60_000),
          )
        : (await store.listPushDevices(userId)).filter((d) => d.ready);
    if (devices.length === 0) return;

    const tickets = await push.send(devices.map((d) => pushMessage(d, target, now)));
    const sent: { id: string; ticketId: string }[] = [];
    const gone: string[] = [];
    tickets.forEach((ticket, i) => {
      const { id } = devices[i] as PushDevice;
      if ('ticketId' in ticket) sent.push({ id, ticketId: ticket.ticketId });
      else if (ticket.error === DEVICE_GONE) gone.push(id);
      else warn(deps, ticket.error);
    });
    await store.setPushTickets(sent);
    await store.deletePushDevices(gone);
  } catch (error) {
    report(deps, error, userId, kind);
  } finally {
    await deps.monitor.flush();
  }
}

function report(deps: PushDeps, error: unknown, userId: string, kind: PushKind) {
  deps.monitor.exception(error, {
    route: `push:${kind}`,
    method: 'JOB',
    requestId: kind,
    userId,
  });
}

/** The daily cron (AC12): the devices nobody refreshed in 90 days and the ones Expo says are gone. */
export async function deleteStalePushDevices(deps: PushDeps): Promise<number> {
  const { push, store } = deps;
  const stale = await store.deletePushDevicesBefore(
    new Date(deps.now().getTime() - NOTIFICATION_RULES.deviceStaleDays * 86_400_000),
  );
  if (!push) return stale;
  try {
    return stale + (await readReceipts(deps, push, await store.listTicketedPushDevices(), true));
  } catch (error) {
    // The other work of the cron must not fail with Expo.
    deps.monitor.exception(error, {
      route: 'push:receipts',
      method: 'JOB',
      requestId: 'cron',
      userId: null,
    });
    return stale;
  }
}
