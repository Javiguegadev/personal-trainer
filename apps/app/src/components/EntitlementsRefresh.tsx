import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useEntitlements } from '@/lib/api';

/**
 * Keeps what the plan allows today fresh (spec 028 AC10): read when the signed-in app opens and each
 * time it comes back to the front; a refusal of a capped route marks it stale (`onCapRefusal`), and
 * this observer reads it again at once. It draws nothing.
 */
export function EntitlementsRefresh() {
  const { refetch } = useEntitlements();
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refetch();
    });
    return () => subscription.remove();
  }, [refetch]);
  return null;
}
