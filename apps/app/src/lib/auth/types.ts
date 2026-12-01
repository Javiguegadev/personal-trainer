/**
 * Auth port used by the whole app. Implementations: the mock (dev/E2E), the Supabase one (email OTP +
 * Google), and a placeholder when the Supabase env is missing. Screens depend only on this interface.
 */
export interface AuthSession {
  userId: string;
  email: string | null;
  accessToken: string;
}

export type AuthState =
  | { status: 'loading'; session: null }
  | { status: 'signedOut'; session: null }
  | { status: 'signedIn'; session: AuthSession };

/** Each code maps to the i18n key `auth.errors.<code>`. */
export type AuthErrorCode =
  | 'invalid_email'
  | 'invalid_code'
  | 'expired_code'
  | 'rate_limited'
  | 'network'
  | 'cancelled'
  | 'not_configured'
  | 'unknown';

export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(`auth: ${code}`);
    this.name = 'AuthError';
  }
}

/** What an Apple sign-in hands back besides the session (spec 018 AC11). */
export interface AppleSignInResult {
  /** Apple's one-time code, for the API to keep a token it can revoke; null when Apple gave none. */
  authorizationCode: string | null;
}

export interface AuthAdapter {
  /** Snapshot for `useSyncExternalStore`: the same object until the state changes. */
  getState(): AuthState;
  subscribe(listener: () => void): () => void;
  /** Restores a stored session (AC4). Safe to call more than once. */
  init(): Promise<void>;
  /** Sends a 6-digit code by email (AC1). */
  sendEmailCode(email: string): Promise<void>;
  /** Signs in with the code; throws `invalid_code` / `expired_code` (AC2). */
  verifyEmailCode(email: string, code: string): Promise<void>;
  /** AC3. */
  signInWithGoogle(): Promise<void>;
  /**
   * iOS only (spec 018 AC10): the native Apple sheet, then Supabase with its identity token. Throws
   * `cancelled` when the sheet is closed.
   */
  signInWithApple(): Promise<AppleSignInResult>;
  /** Removes the session from the device (AC4). */
  signOut(): Promise<void>;
  getAccessToken(): Promise<string | null>;
}
