import type { SafetyFlag } from '@pt/contracts';
import { computeAge } from '../dates';

const ADULT = 18;

/**
 * Whether the app offers, keeps and shows photos of the meals (spec 043 AC12): not under 18, and not with
 * `ed_soft_stop`, where going back over photos of food can feed the checking the signal warns about.
 */
export function mealPhotosAllowed(person: {
  safetyFlags: readonly SafetyFlag[];
  birthDate: string;
  today: string;
}): boolean {
  return (
    !person.safetyFlags.includes('ed_soft_stop') &&
    !person.safetyFlags.includes('teen_limited') &&
    computeAge(person.birthDate, person.today) >= ADULT
  );
}
