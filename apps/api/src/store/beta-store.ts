import { eq, schema, type Db } from '@pt/db';
import type { Store } from '../deps';

const { betaInvites, consents, profiles } = schema;

/** The closed beta's invite list (spec 018 AC7, AC9): read and deleted by the API, written by the script. */
export function createBetaStore(
  db: Db,
): Pick<Store, 'isInvited' | 'hasAccountData' | 'deleteInvite'> {
  return {
    async isInvited(email) {
      const [row] = await db
        .select({ email: betaInvites.email })
        .from(betaInvites)
        .where(eq(betaInvites.email, email))
        .limit(1);
      return row !== undefined;
    },

    async hasAccountData(userId) {
      const [profile] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.id, userId))
        .limit(1);
      if (profile) return true;
      const [consent] = await db
        .select({ userId: consents.userId })
        .from(consents)
        .where(eq(consents.userId, userId))
        .limit(1);
      return consent !== undefined;
    },

    async deleteInvite(email) {
      await db.delete(betaInvites).where(eq(betaInvites.email, email));
    },
  };
}
