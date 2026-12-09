import type { LinkedProfessional, Profession, ProScope } from '@pt/contracts';
import { daysBetween, formatList, formatShortDate, momentParts, sortScopes } from '@pt/core';
import { useI18n } from './useI18n';

/** The shared wording of professionals and links (spec 022): moments, professions, scopes, registry. */
export function useProText() {
  const { t, format, locale } = useI18n();
  const p = t.pro;
  /** "dietista-nutricionista y entrenador personal"; capitalized to start a line. */
  const professionsInline = (professions: readonly Profession[]) =>
    formatList(
      sortScopes(professions).map((x) => p.professionsInline[x]),
      locale,
    );
  /** "nutrición y entrenamiento". */
  const scopesInline = (scopes: readonly ProScope[]) =>
    formatList(
      sortScopes(scopes).map((x) => p.scopesInline[x]),
      locale,
    );
  return {
    /** "hoy, 10:42", "ayer, 18:05", "mañana, 09:00", "el 3 dic, 10:42" (AC9). */
    moment: (iso: string, now: Date) => {
      const parts = momentParts(new Date(iso), now, locale);
      return format(p.moment[parts.day], { date: parts.date, time: parts.time });
    },
    /** A day against `today`: "hoy", "ayer", "el 3 dic". */
    day: (isoDate: string, today: string) => {
      const offset = daysBetween(today, isoDate);
      if (offset === 0) return p.day.today;
      if (offset === -1) return p.day.yesterday;
      return format(p.day.other, {
        date: formatShortDate(isoDate, locale, isoDate.slice(0, 4) !== today.slice(0, 4)),
      });
    },
    professionsInline,
    professions: (professions: readonly Profession[]) => capitalize(professionsInline(professions)),
    scopesInline,
    scopes: (scopes: readonly ProScope[]) => capitalize(scopesInline(scopes)),
    /** "CODINAN, n.º AND-00123", the body alone, or null without either. */
    registry: (professional: Pick<LinkedProfessional, 'registryBody' | 'registryNumber'>) =>
      professional.registryBody && professional.registryNumber
        ? format(p.request.registry, {
            body: professional.registryBody,
            number: professional.registryNumber,
          })
        : professional.registryBody,
  };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
