import { describe, expect, it } from 'vitest';
import { context } from '../assistant/test-fixtures';
import { coachContext } from './offered';

describe('coachContext (spec 033 AC7)', () => {
  const adult = context();
  it('leaves the slice of an adult without limits as it is', () => {
    expect(coachContext(adult)).toBe(adult);
  });

  it.each(['minor', 'low_bmi'] as const)(
    'hides the weight history and the average for %s',
    (limit) => {
      const slice = coachContext({ ...adult, profile: { ...adult.profile, limits: [limit] } });
      expect(slice.weightTrend).toBeNull();
      expect(slice.review?.summary).toMatchObject({
        averageKcal: null,
        weightAverage: null,
        weightRatePerWeek: null,
        workouts: adult.review?.summary.workouts,
      });
      expect(slice.targets).toEqual(adult.targets);
    },
  );
});
