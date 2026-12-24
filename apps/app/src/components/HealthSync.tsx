import { useHealthSync } from '@/hooks/useHealthSync';

/** Runs the health sync while the signed-in app is open (spec 027 AC4); it draws nothing. */
export function HealthSync() {
  useHealthSync();
  return null;
}
