/**
 * The public legal pages (spec 018 AC17): the privacy policy and the beta terms, in es and en, under
 * `EXPO_PUBLIC_LEGAL_URL` (for example `https://<domain>/legal`) at `/<locale>/privacy` and
 * `/<locale>/terms`. Without the variable (dev) the app shows no links.
 */
import type { Locale } from '@pt/i18n';

export type LegalPage = 'privacy' | 'terms';

export function legalUrl(base: string | undefined, page: LegalPage, locale: Locale): string | null {
  const trimmed = base?.trim().replace(/\/+$/, '');
  if (!trimmed || !/^https?:\/\/[^/\s]+/.test(trimmed)) return null;
  return `${trimmed}/${locale}/${page}`;
}

/** Inlined at build time, as every `EXPO_PUBLIC_*` value. */
export const LEGAL_BASE_URL = process.env.EXPO_PUBLIC_LEGAL_URL;
