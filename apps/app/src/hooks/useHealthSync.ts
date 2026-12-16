import type { HealthSyncReason } from '@pt/core';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useDayStartMinute, useToday } from '@/hooks/useToday';
import { useHealthImport, useMe } from '@/lib/api';
import { useHealthState } from '@/lib/health/state';
import { runHealthSync, type HealthSyncInput, type HealthSyncResult } from '@/lib/health/sync';

type Runner = (reason: HealthSyncReason) => Promise<HealthSyncResult>;

let runner: Runner | null = null;

/**
 * Asks for a sync from anywhere (pull-to-refresh on Today, "Conectar"); nothing happens before the
 * signed-in app mounted `useHealthSync` or without a connected store.
 */
export function requestHealthSync(reason: HealthSyncReason): Promise<HealthSyncResult> {
  return runner ? runner(reason) : Promise.resolve('skipped');
}

/**
 * What a sync needs from the signed-in app: the day, the day start, `ed_soft_stop` and the queue.
 * Used by `useHealthSync` and by "Conectar" (spec 027 AC3).
 */
export function useHealthSyncInput(): Omit<HealthSyncInput, 'reason'> {
  const { t } = useI18n();
  const today = useToday();
  const dayStartMinute = useDayStartMinute();
  const profile = useMe({ enabled: false }).data?.profile;
  const { mutate } = useHealthImport();
  return {
    today,
    clock: { dayStartMinute },
    hideWeight: profile?.safetyFlags.includes('ed_soft_stop') ?? false,
    nameOf: (key) => t.health.workoutNames[key],
    send: (request) => mutate(request),
  };
}

/**
 * The health sync of the signed-in app (spec 027 AC4): on app open and each time the app comes back
 * to the foreground, at most every 15 min, never in the background (D6). Mounted once.
 */
export function useHealthSync(): void {
  const input = useHealthSyncInput();
  const connected = useHealthState().platform !== null;
  const run = useCallback<Runner>((reason) => runHealthSync({ ...input, reason }), [input]);

  useEffect(() => {
    runner = run;
    return () => {
      if (runner === run) runner = null;
    };
  }, [run]);

  useEffect(() => {
    if (!connected) return;
    void requestHealthSync('foreground');
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void requestHealthSync('foreground');
    });
    return () => subscription.remove();
  }, [connected]);
}
