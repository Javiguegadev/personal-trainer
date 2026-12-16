import type { StrengthStatus } from '@pt/contracts';
import { strengthDeviceContext } from '@pt/api-client';
import { effectiveStatus } from '@pt/core';
import { useMe, useStrengthStanding, useWeights } from '@/lib/api';
import { useI18n } from './useI18n';
import { useToday } from './useToday';

/**
 * The strength standing as the device sees it (spec 024 AC10, AC12, AC15): the cached standing, and
 * its status with the cached profile's flags and today's body weight read again (M3), so a flag raised
 * since hides the percentiles at once, offline too. `status` is null until a standing is cached.
 */
export function useDeviceStanding() {
  const { locale } = useI18n();
  const today = useToday();
  const me = useMe();
  const weights = useWeights(today);
  const query = useStrengthStanding(locale, today);
  const standing = query.data ?? null;
  const context = strengthDeviceContext(me.data, weights.data, today);
  let status: StrengthStatus | null = standing?.status ?? null;
  if (standing && context) {
    status = effectiveStatus({
      standing,
      profile: context.profile,
      bodyWeightKg: context.bodyWeightKg,
      today,
    });
  }
  return { query, standing, status };
}
