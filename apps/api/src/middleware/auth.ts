import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { createMiddleware } from 'hono/factory';
import { CONSENT_VERSION } from '@pt/contracts';
import { z } from 'zod';
import type { Deps, Store, VerifyToken } from '../deps';
import { apiError, type AuthEnv } from '../http';
import { betaAccess } from '../services/invites';

const Uuid = z.uuid();

/**
 * Verifies Supabase access tokens (asymmetric signing keys) against the project's JWKS (AC5).
 * `userId = sub`; only `authenticated` tokens are accepted (the anon key has no user).
 */
export function createJwtVerifier(options: { jwks: JWTVerifyGetKey; issuer: string }): VerifyToken {
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, options.jwks, {
        issuer: options.issuer,
        audience: 'authenticated',
      });
      if (!Uuid.safeParse(payload.sub).success) return null;
      return {
        userId: payload.sub as string,
        email: typeof payload.email === 'string' ? payload.email : null,
      };
    } catch {
      return null;
    }
  };
}

/** JWKS + issuer of a Supabase project, e.g. `https://xyz.supabase.co`. */
export function supabaseJwtVerifier(supabaseUrl: string): VerifyToken {
  const base = supabaseUrl.replace(/\/+$/, '');
  return createJwtVerifier({
    jwks: createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`)),
    issuer: `${base}/auth/v1`,
  });
}

export interface AuthOptions {
  /**
   * How the closed beta's invite list applies (spec 018 AC7). `required` (the default): only an
   * invited account. `or-removed`: also an account whose invite was removed, so the person can still
   * download their data (`GET /me/export`); `not_invited` is still refused. `off`: no check, only
   * `DELETE /me` (the person can always delete their data).
   */
  invite?: 'required' | 'or-removed' | 'off';
}

/**
 * 401 without a valid token; then, with the invite list on, 403 `not_invited` or `invite_removed`
 * (spec 018 AC7), before any consent check or write.
 */
export function requireAuth(
  deps: Pick<Deps, 'verifyToken' | 'store' | 'authAdmin' | 'betaInviteOnly'>,
  options: AuthOptions = {},
) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    const user = match ? await deps.verifyToken(match[1] as string) : null;
    if (!user) return apiError(c, 401, 'unauthorized');
    c.set('user', user);
    const mode = options.invite ?? 'required';
    if (deps.betaInviteOnly && mode !== 'off') {
      const access = await betaAccess(deps, user);
      const allowed =
        access === 'invited' || (access === 'invite_removed' && mode === 'or-removed');
      if (!allowed) return apiError(c, 403, access);
    }
    await next();
  });
}

/** Routes that store or process health data need the explicit consent (AC7). Use after `requireAuth`. */
export function requireConsent(store: Store) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    // A consent given to an older version of the text does not count (spec 002 AC14).
    if (!(await store.hasConsent(c.var.user.userId, 'health_data', CONSENT_VERSION))) {
      return apiError(c, 403, 'consent_required');
    }
    await next();
  });
}
