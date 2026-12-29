import type { Profile } from '@pt/contracts';
import {
  formatNumber,
  healthReadTypes,
  heartHistory,
  type HeartHistory,
  type HeartMetric,
} from '@pt/core';
import { useMemo } from 'react';
import { useHealthMetricsView } from './useHealthMetrics';
import { useI18n } from './useI18n';
import { useToday } from './useToday';

/**
 * The resting heart rate and the variability of the last 28 days against the user's usual ones (spec
 * 041), computed on the device. `allowed` is false under 18 and with `ed_soft_stop`: nothing about the
 * heart shows (AC17).
 */
export function useHeartHistory(profile: Profile) {
  const today = useToday();
  const { data, loading, failed, retry } = useHealthMetricsView();
  const { birthDate, safetyFlags } = profile;
  const allowed = healthReadTypes({ birthDate, safetyFlags, today }).heart;
  const metrics = useMemo(() => {
    const of = (metric: HeartMetric): HeartHistory | null =>
      allowed && data ? heartHistory(data.days, metric, today, safetyFlags) : null;
    return { restingHr: of('restingHr'), hrv: of('hrv') };
  }, [allowed, data, today, safetyFlags]);
  return { allowed, metrics, loading, failed, retry, today };
}

/** How a heart value and its comparison are written; the three states read the same way (AC13). */
export function useHeartText() {
  const { t, format, locale } = useI18n();
  const h = t.healthTab.heart;
  const number = (value: number) => formatNumber(value, locale);
  const value = (metric: HeartMetric, amount: number) =>
    format(metric === 'restingHr' ? t.health.bpm : h.ms, { value: number(amount) });
  return {
    value,
    /** "Dentro de lo habitual en ti", or the days missing to know it; null when it is not compared. */
    state({ comparison }: HeartHistory): string | null {
      switch (comparison.kind) {
        case 'hidden':
          return null;
        case 'missing':
          return comparison.days === 1 ? h.missingOne : format(h.missingOther, comparison);
        case 'known':
          return h.states[comparison.state];
      }
    },
    /** "Lo habitual en ti: de 52 a 60 ppm". */
    range(metric: HeartMetric, { comparison }: HeartHistory): string | null {
      return comparison.kind === 'known'
        ? format(h.range, {
            low: number(comparison.range.low),
            high: value(metric, comparison.range.high),
          })
        : null;
    },
  };
}
