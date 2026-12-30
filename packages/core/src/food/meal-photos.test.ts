import { describe, expect, it } from 'vitest';
import { mealPhotosAllowed } from './meal-photos';

describe('mealPhotosAllowed (spec 043 AC12)', () => {
  const adult = { safetyFlags: [], birthDate: '1990-05-01', today: '2026-12-30' };

  it('is true for an adult, also with other flags', () => {
    expect(mealPhotosAllowed(adult)).toBe(true);
    expect(mealPhotosAllowed({ ...adult, safetyFlags: ['pregnancy', 'low_bmi'] })).toBe(true);
  });

  it('is false with an eating-disorder signal', () => {
    expect(mealPhotosAllowed({ ...adult, safetyFlags: ['ed_soft_stop'] })).toBe(false);
  });

  it('is false under 18, by the flag or by the date of birth', () => {
    expect(mealPhotosAllowed({ ...adult, safetyFlags: ['teen_limited'] })).toBe(false);
    expect(mealPhotosAllowed({ ...adult, birthDate: '2008-12-31' })).toBe(false);
    expect(mealPhotosAllowed({ ...adult, birthDate: '2008-12-30' })).toBe(true);
  });
});
