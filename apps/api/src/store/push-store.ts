import { NOTIFICATION_RULES, type ExportedPushDevice, type Locale } from '@pt/contracts';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  schema,
  sql,
  type Db,
} from '@pt/db';
import type { PushDevice, Store } from '../deps';

const { profiles, pushDevices } = schema;

type Row = typeof pushDevices.$inferSelect;

const quietOf = (row: Row) =>
  row.quietStart === null || row.quietEnd === null
    ? null
    : { startMinute: row.quietStart, endMinute: row.quietEnd };

const toDevice = (row: Row): PushDevice => ({
  id: row.id,
  token: row.token,
  platform: row.platform,
  locale: row.locale as Locale,
  timeZone: row.timeZone,
  proposal: row.proposal,
  ready: row.ready,
  quiet: quietOf(row),
  lastTicketId: row.lastTicketId,
});

/** The phones the API pushes to (spec 034 AC9–AC12). */
export function createPushStore(
  db: Db,
): Pick<
  Store,
  | 'savePushDevice'
  | 'deletePushDevice'
  | 'listPushDevices'
  | 'listTicketedPushDevices'
  | 'claimProposalPush'
  | 'setPushTickets'
  | 'deletePushDevices'
  | 'deletePushDevicesBefore'
> {
  return {
    async savePushDevice(userId, { token, quiet, ...device }, at) {
      return db.transaction(async (tx) => {
        // The row lock serialises one user's devices, so two at once cannot pass the limit.
        const [profile] = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.id, userId))
          .for('update');
        if (!profile) return false;
        const row = {
          ...device,
          userId,
          quietStart: quiet?.startMinute ?? null,
          quietEnd: quiet?.endMinute ?? null,
          updatedAt: at,
        };
        await tx
          .insert(pushDevices)
          .values({ ...row, token, createdAt: at })
          .onConflictDoUpdate({
            target: pushDevices.token,
            set: {
              ...row,
              // Another account's phone: its hourly limit starts again.
              lastProposalPushAt: sql`case when ${pushDevices.userId} = ${userId} then ${pushDevices.lastProposalPushAt} end`,
            },
          });
        const extra = await tx
          .select({ id: pushDevices.id })
          .from(pushDevices)
          .where(eq(pushDevices.userId, userId))
          .orderBy(desc(pushDevices.updatedAt), desc(pushDevices.id))
          .offset(NOTIFICATION_RULES.devicesMax);
        if (extra.length > 0) {
          await tx.delete(pushDevices).where(
            inArray(
              pushDevices.id,
              extra.map((e) => e.id),
            ),
          );
        }
        return true;
      });
    },

    async deletePushDevice(userId, token) {
      await db
        .delete(pushDevices)
        .where(and(eq(pushDevices.userId, userId), eq(pushDevices.token, token)));
    },

    async listPushDevices(userId) {
      const rows = await db
        .select()
        .from(pushDevices)
        .where(eq(pushDevices.userId, userId))
        .orderBy(asc(pushDevices.createdAt), asc(pushDevices.id));
      return rows.map(toDevice);
    },

    async listTicketedPushDevices() {
      const rows = await db.select().from(pushDevices).where(isNotNull(pushDevices.lastTicketId));
      return rows.map(toDevice);
    },

    async claimProposalPush(userId, at, since) {
      // One statement: of two proposals at once, the second finds the rows already claimed.
      const rows = await db
        .update(pushDevices)
        .set({ lastProposalPushAt: at })
        .where(
          and(
            eq(pushDevices.userId, userId),
            eq(pushDevices.proposal, true),
            or(isNull(pushDevices.lastProposalPushAt), lte(pushDevices.lastProposalPushAt, since)),
            // Per client, not per device: one registered a minute ago waits too.
            sql`not exists (select 1 from push_devices other where other.user_id = ${userId} and other.last_proposal_push_at > ${since.toISOString()}::timestamptz)`,
          ),
        )
        .returning();
      return rows.map(toDevice);
    },

    async setPushTickets(tickets) {
      for (const { id, ticketId } of tickets) {
        await db.update(pushDevices).set({ lastTicketId: ticketId }).where(eq(pushDevices.id, id));
      }
    },

    async deletePushDevices(ids) {
      if (ids.length === 0) return 0;
      const deleted = await db
        .delete(pushDevices)
        .where(inArray(pushDevices.id, [...ids]))
        .returning({ id: pushDevices.id });
      return deleted.length;
    },

    async deletePushDevicesBefore(before) {
      const deleted = await db
        .delete(pushDevices)
        .where(lt(pushDevices.updatedAt, before))
        .returning({ id: pushDevices.id });
      return deleted.length;
    },
  };
}

/** The devices in "Descargar mis datos" (AC17), without the token. */
export async function exportPushDevices(db: Db, userId: string): Promise<ExportedPushDevice[]> {
  const rows = await db
    .select()
    .from(pushDevices)
    .where(eq(pushDevices.userId, userId))
    .orderBy(asc(pushDevices.createdAt), asc(pushDevices.id));
  return rows.map((row) => ({
    platform: row.platform,
    locale: row.locale as Locale,
    timeZone: row.timeZone,
    proposal: row.proposal,
    ready: row.ready,
    quiet: quietOf(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}
