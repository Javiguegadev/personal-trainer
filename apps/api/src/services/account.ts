import type { AuthUser, Deps } from '../deps';
import { inviteEmail } from './invites';

/**
 * "Borrar mi cuenta" (spec 001 AC24): deleting the auth user cascades to every user row; then the
 * person's invite goes too, so nothing of them stays (spec 018 AC9). Works without an invite.
 */
export async function deleteAccount(
  deps: Pick<Deps, 'store' | 'authAdmin'>,
  user: AuthUser,
): Promise<void> {
  await deps.authAdmin.deleteUser(user.userId);
  const email = inviteEmail(user.email);
  if (email) await deps.store.deleteInvite(email);
}
