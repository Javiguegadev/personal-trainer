import { SignJWT, importPKCS8 } from 'jose';

const APPLE = 'https://appleid.apple.com';
const TIMEOUT_MS = 10_000;

/** The Sign in with Apple key of the app (Apple Developer → Keys), server only. */
export interface AppleConfig {
  /** The iOS bundle identifier, the `aud` of the app's identity tokens. */
  clientId: string;
  teamId: string;
  keyId: string;
  /** The `.p8` key in PEM (PKCS#8). */
  privateKey: string;
}

/**
 * Apple's token endpoints (spec 018 AC11): the refresh token of an account is kept only to revoke it
 * when the account is deleted (App Store rule 5.1.1(v)).
 */
export interface AppleAuth {
  /** Apple's refresh token for the app's one-time authorization code, or null when Apple refuses it. */
  exchange(authorizationCode: string): Promise<string | null>;
  /** Revokes a refresh token; throws when Apple does not confirm it. */
  revoke(refreshToken: string): Promise<void>;
}

/** The client secret: a short-lived ES256 JWT signed with the app's key (Apple's format). */
async function clientSecret(config: AppleConfig, now: Date): Promise<string> {
  const key = await importPKCS8(config.privateKey, 'ES256');
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: config.keyId })
    .setIssuer(config.teamId)
    .setSubject(config.clientId)
    .setAudience(APPLE)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 300)
    .sign(key);
}

export function createAppleClient(
  config: AppleConfig,
  options: { fetch?: typeof fetch; now?: () => Date } = {},
): AppleAuth {
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());

  async function post(path: string, fields: Record<string, string>): Promise<Response> {
    return fetchImpl(`${APPLE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: await clientSecret(config, now()),
        ...fields,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  return {
    async exchange(authorizationCode) {
      try {
        const res = await post('/auth/token', {
          code: authorizationCode,
          grant_type: 'authorization_code',
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { refresh_token?: unknown };
        return typeof body.refresh_token === 'string' && body.refresh_token
          ? body.refresh_token
          : null;
      } catch {
        // Apple unreachable: the sign-in already succeeded, the app ignores the answer.
        return null;
      }
    },

    async revoke(refreshToken) {
      const res = await post('/auth/revoke', {
        token: refreshToken,
        token_type_hint: 'refresh_token',
      });
      if (!res.ok) throw new Error(`Apple token revoke failed with HTTP ${res.status}`);
    },
  };
}
