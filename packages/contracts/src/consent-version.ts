/**
 * Version of the consent text shown to the user. Bump it when the text changes: a consent given to an
 * older version no longer counts, so the app asks again (spec 002 AC13, AC14). Spec 022 names the
 * professionals a user may give access to, and each link records the version it was accepted with.
 * Spec 023 names the water drunk.
 */
export const CONSENT_VERSION = '2026-12-v14';
