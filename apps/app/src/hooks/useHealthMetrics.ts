import type { HealthMetricsResponse } from '@pt/contracts';
import { visibleHealthMetrics } from '@pt/core';
import { useMemo } from 'react';
import { useHealthMetrics, useMe } from '@/lib/api';
import { useToday } from './useToday';

/**
 * The nights, heart values and workout metrics (spec 040) the user may see now: the copy kept for
 * offline use may be older than a flag that hides them, so the rule of the API runs here too.
 */
export function useHealthMetricsView(): {
  data: HealthMetricsResponse | undefined;
  loading: boolean;
  failed: boolean;
  retry: () => void;
} {
  const today = useToday();
  const profile = useMe({ enabled: false }).data?.profile;
  const query = useHealthMetrics(today);
  const data = useMemo(
    () =>
      query.data && profile
        ? visibleHealthMetrics(query.data, {
            safetyFlags: profile.safetyFlags,
            birthDate: profile.birthDate,
            today,
          })
        : undefined,
    [query.data, profile, today],
  );
  return {
    data,
    loading: query.isPending && query.fetchStatus === 'fetching',
    failed: !query.data && !query.isFetching,
    retry: () => void query.refetch(),
  };
}
