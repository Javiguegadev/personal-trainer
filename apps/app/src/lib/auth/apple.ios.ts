/**
 * The native Apple sheet (spec 018 AC10): only the email is asked (never the name), with a nonce so the
 * identity token cannot be replayed. A cancelled sheet becomes `AuthError('cancelled')`.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import type { AppleCredential } from './apple';
import { AuthError } from './types';

export type { AppleCredential };

export function isAppleSignInAvailable(): Promise<boolean> {
  return AppleAuthentication.isAvailableAsync();
}

export async function appleCredential(): Promise<AppleCredential> {
  const nonce = randomUUID();
  const hashed = await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
    if (code === 'ERR_REQUEST_CANCELED') throw new AuthError('cancelled');
    throw error;
  }
  if (!credential.identityToken) throw new Error('Apple returned no identity token');
  return {
    identityToken: credential.identityToken,
    authorizationCode: credential.authorizationCode,
    nonce,
  };
}
