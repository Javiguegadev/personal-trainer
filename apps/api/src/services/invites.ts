import { InviteEmailSchema } from '@pt/contracts';
import type { AuthUser, Deps } from '../deps';

export type BetaAccess = 'invited' | 'not_invited' | 'invite_removed';

/** The token's email as the invite list stores it (trimmed, lower case), or null. */
export function inviteEmail(email: string | null): string | null {
  if (!email) return null;
  const parsed = InviteEmailSchema.safeParse(email);
  return parsed.success ? parsed.data : null;
}

/**
 * Whether the closed beta lets this account in (spec 018 AC7). An account that is not on the list and
 * never used the app (no profile, no consent) is deleted, so no account stays; one that holds data
 * keeps it until the person deletes it (`invite_removed`).
 */
export async function betaAccess(
  deps: Pick<Deps, 'store' | 'authAdmin'>,
  user: AuthUser,
): Promise<BetaAccess> {
  const email = inviteEmail(user.email);
  if (email && (await deps.store.isInvited(email))) return 'invited';
  if (await deps.store.hasAccountData(user.userId)) return 'invite_removed';
  await deps.authAdmin.deleteUser(user.userId);
  return 'not_invited';
}
