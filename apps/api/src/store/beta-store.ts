import { eq, schema, type Db } from '@pt/db';
import type { Store } from '../deps';

const { appleTokens, betaInvites, consents, profiles } = schema;

/**
 * The closed beta (spec 018): the invite list, read and deleted by the API and written by the script
 * (AC7, AC9), and the Apple refresh tokens, kept only to revoke them (AC11).
 */
export function createBetaStore(
  db: Db,
): Pick<
  Store,
  | 'isInvited'
  | 'isLabAccount'
  | 'hasAccountData'
  | 'deleteInvite'
  | 'saveAppleToken'
  | 'getAppleToken'
> {
  return {
    async isInvited(email) {
      const [row] = await db
        .select({ email: betaInvites.email })
        .from(betaInvites)
        .where(eq(betaInvites.email, email))
        .limit(1);
      return row !== undefined;
    },

    async isLabAccount(email) {
      const [row] = await db
        .select({ lab: betaInvites.lab })
        .from(betaInvites)
        .where(eq(betaInvites.email, email))
        .limit(1);
      return row?.lab ?? false;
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

    async saveAppleToken(userId, refreshToken, at) {
      await db
        .insert(appleTokens)
        .values({ userId, refreshToken, createdAt: at })
        .onConflictDoUpdate({ target: appleTokens.userId, set: { refreshToken, createdAt: at } });
    },

    async getAppleToken(userId) {
      const [row] = await db
        .select({ refreshToken: appleTokens.refreshToken })
        .from(appleTokens)
        .where(eq(appleTokens.userId, userId))
        .limit(1);
      return row?.refreshToken ?? null;
    },
  };
}
