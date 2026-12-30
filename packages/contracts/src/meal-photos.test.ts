import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import { MealPhotosQuerySchema, MealPhotoUploadSchema } from './meal-photos';

describe('meal photos (spec 043)', () => {
  it('reads 31 days at most, in order', () => {
    const ok = (from: string, to: string) => MealPhotosQuerySchema.safeParse({ from, to }).success;
    expect(ok('2026-12-01', '2026-12-31')).toBe(true);
    expect(ok('2026-12-01', '2027-01-01')).toBe(false);
    expect(ok('2026-12-02', '2026-12-01')).toBe(false);
  });

  it('takes only a JPEG (AC5)', () => {
    const upload = (mediaType: string) =>
      MealPhotoUploadSchema.safeParse({
        localDate: '2026-12-29',
        mealType: 'lunch',
        image: { mediaType, data: '/9j/' },
      }).success;
    expect(upload('image/jpeg')).toBe(true);
    expect(upload('image/png')).toBe(false);
  });

  it('asks for the consent again (AC13)', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v25');
  });
});
