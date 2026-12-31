import type { AuthUser, Deps } from '../deps';
import { inviteEmail } from './invites';
import { deleteAllMealPhotos } from './meal-photos';

/**
 * "Borrar mi cuenta" (spec 001 AC24). An Apple account's refresh token is revoked first (spec 018
 * AC11); a failed revoke is reported and never blocks the deletion. Deleting the auth user cascades
 * to every user row, the token included; then the person's invite goes too, so nothing of them stays
 * (spec 018 AC9). Works without an invite. The photo files go before the account, whose rows name them; if
 * Storage fails, the daily job deletes them (spec 043 AC15).
 */
export async function deleteAccount(
  deps: Pick<Deps, 'store' | 'authAdmin' | 'apple' | 'monitor' | 'photoFiles' | 'now'>,
  user: AuthUser,
  requestId: string,
): Promise<void> {
  const appleToken = await deps.store.getAppleToken(user.userId);
  if (appleToken) {
    try {
      if (!deps.apple)
        throw new Error('Apple token revoke skipped: the Apple key is not configured');
      await deps.apple.revoke(appleToken);
    } catch (error) {
      deps.monitor.exception(error, {
        route: '/me',
        method: 'DELETE',
        requestId,
        userId: user.userId,
      });
    }
  }
  // A professional's proposals that no client accepted go with them; the accepted ones stay in their
  // clients' data, without the link or the sender (spec 022 AC20, D30).
  await deps.store.deleteUnacceptedProposals(user.userId);
  await deleteAllMealPhotos(deps, user.userId);
  await deps.authAdmin.deleteUser(user.userId);
  const email = inviteEmail(user.email);
  if (email) await deps.store.deleteInvite(email);
}
