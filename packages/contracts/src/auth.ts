import { z } from 'zod';

/**
 * Apple's one-time authorization code, sent by the iOS app right after a Sign in with Apple (spec 018
 * AC11). The API exchanges it for a refresh token, kept only to revoke it when the account is deleted.
 */
export const AppleAuthorizationRequestSchema = z.object({
  authorizationCode: z.string().trim().min(1).max(2000),
});
export type AppleAuthorizationRequest = z.infer<typeof AppleAuthorizationRequestSchema>;

/** The closed beta (spec 018 AC7–AC9): the invite list is the human's, managed with a script. */
export const BETA_INVITE_LIMITS = {
  /** Who the person is, for the human ("gym friend"). */
  noteMaxLength: 200,
} as const;

/**
 * An invited email as stored and compared (spec 018 AC7, AC9): trimmed and in lower case, so
 * "Ana@Example.com " in the list matches the token of "ana@example.com".
 */
export const InviteEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(320));
