import type { AdaptationChange, AdaptationReason, TrainingAdaptation, Units } from '@pt/contracts';
import { formatDuration } from '@pt/core';
import { useI18n } from './useI18n';
import { useSetFormat } from './useSetFormat';

/** The fixed words of the weekly training proposal (spec 031 AC1, AC3, AC7, AC8). */
export function useAdaptationText(units: Units) {
  const { t, format } = useI18n();
  const fmt = useSetFormat(units);
  const a = t.adaptation;

  const change = (c: AdaptationChange): string => {
    switch (c.kind) {
      case 'raise_weight':
      case 'lower_weight':
        return format(a.change.load, {
          name: c.label,
          from: fmt.weight(c.fromKg),
          to: fmt.weight(c.toKg),
        });
      case 'raise_reps':
        return format(a.change.reps, {
          name: c.label,
          from: `${c.from.min}–${c.from.max}`,
          to: `${c.to.min}–${c.to.max}`,
        });
      case 'raise_time':
        return format(a.change.load, {
          name: c.label,
          from: formatDuration(c.fromS),
          to: formatDuration(c.toS),
        });
      case 'swap':
        return c.to
          ? format(a.change.swap, { from: c.label, to: c.to.label })
          : format(a.change.stalled, { count: c.sessions, name: c.label });
      case 'deload':
        return a.change.deload;
    }
  };

  /** Why, in core's words: shown until the AI's reason arrives, and when there is none. */
  const why = (c: AdaptationChange): string =>
    c.kind === 'deload' ? a.why.deload : format(a.why[c.kind], { count: c.sessions });

  const reason = (r: AdaptationReason, adaptation: TrainingAdaptation): string =>
    r === 'few_sessions'
      ? format(a.reasons.few_sessions, {
          done: adaptation.inputs.sessionsDone,
          expected: adaptation.inputs.sessionsExpected ?? '–',
        })
      : a.reasons[r];

  /** The card's line (AC1, AC3). */
  const headline = (adaptation: TrainingAdaptation): string => {
    if (adaptation.status === 'no_change') return a.card.noChange;
    if (adaptation.changes.some((c) => c.kind === 'deload')) return a.card.deload;
    const count = adaptation.changes.length;
    return count === 1 ? a.card.changesOne : format(a.card.changesOther, { count });
  };

  return { change, why, reason, headline };
}
