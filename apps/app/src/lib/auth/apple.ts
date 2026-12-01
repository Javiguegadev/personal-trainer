/**
 * Sign in with Apple is iOS only (spec 018 AC10): on Android the button is not shown, so these are never
 * reached. The iOS version is `apple.ios.ts`.
 */
export interface AppleCredential {
  /** The JWT Supabase verifies. */
  identityToken: string;
  /** Apple's one-time code, exchanged by the API for a revocable token (AC11). */
  authorizationCode: string | null;
  /** The raw nonce: Apple got its SHA-256, Supabase compares the two. */
  nonce: string;
}

export async function isAppleSignInAvailable(): Promise<boolean> {
  return false;
}

export async function appleCredential(): Promise<AppleCredential> {
  throw new Error('Sign in with Apple is only available on iOS');
}
