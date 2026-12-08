import { localToday } from '@pt/core';
import { useCallback, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useMe } from '@/lib/api';
import { createDayClock } from '@/lib/dayClock';
import { profileWeek } from '@/lib/week';

const dayClock = createDayClock({
  onResume: (callback) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') callback();
    });
    return () => subscription.remove();
  },
});

/** "Mi día empieza a las" of the cached profile (spec 010 AC6); 0 (midnight) until it is known. */
export function useDayStartMinute(): number {
  return profileWeek(useMe({ enabled: false }).data?.profile).dayStartMinute;
}

/**
 * The user's local date (YYYY-MM-DD), sent with every write; the API checks it is ±1 day. Before
 * "Mi día empieza a las" it is still the day before (spec 010 AC6): Today, the Food tab, the weight
 * sheet and the Training tab all read it from here. It moves to the new day while the app is open and
 * when it comes back to the front, so a tab left open overnight does not keep yesterday.
 */
export function useToday(): string {
  const dayStart = useDayStartMinute();
  const getSnapshot = useCallback(() => localToday(dayClock.now(), dayStart), [dayStart]);
  return useSyncExternalStore(dayClock.subscribe, getSnapshot, getSnapshot);
}
