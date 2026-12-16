import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { healthAvailability } from '@/lib/health/sync';
import type { HealthAvailability, HealthStore } from '@/lib/health/types';

export interface HealthAvailabilityState {
  /** Null while it is being checked. */
  availability: HealthAvailability | null;
  store: HealthStore | null;
}

/**
 * Whether this device can read Apple Health or Health Connect (spec 027 AC1, AC2). Checked again when
 * the app comes back to the front: the user may have just installed Health Connect from its Play
 * Store page.
 */
export function useHealthAvailability(): HealthAvailabilityState {
  const [state, setState] = useState<HealthAvailabilityState>({
    availability: null,
    store: null,
  });
  useEffect(() => {
    let alive = true;
    const check = () => {
      void healthAvailability().then(
        (result) => {
          if (alive) setState(result);
        },
        () => {
          if (alive) setState({ availability: 'unavailable', store: null });
        },
      );
    };
    check();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return state;
}
