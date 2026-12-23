import { describe, expect, it } from 'vitest';
import { coachSuggestionData, suggestedQuestions, type SuggestionInput } from './suggestions';

const input = (over: Partial<SuggestionInput> = {}): SuggestionInput => ({
  goalApplied: 'lose',
  flags: [],
  hasReview: false,
  readinessChanged: false,
  ...over,
});

describe('suggestedQuestions (AC1, AC2, AC14)', () => {
  it('shows up to 4 of the fixed list, in order', () => {
    expect(suggestedQuestions(input(), null)).toEqual([
      'why_target',
      'protein_need',
      'loss_pace',
      'rest_between_sets',
    ]);
  });

  it('asks why the session changed only when readiness changed it, and about the review only with one', () => {
    expect(suggestedQuestions(input({ goalApplied: 'maintain' }), null)).toEqual([
      'why_target',
      'protein_need',
      'rest_between_sets',
      'sleep_training',
    ]);
    expect(
      suggestedQuestions(
        input({ goalApplied: 'maintain', readinessChanged: true, hasReview: true }),
        null,
      ),
    ).toEqual(['why_target', 'protein_need', 'why_session_changed', 'why_review']);
  });

  it("puts the entry point's question first", () => {
    expect(suggestedQuestions(input({ readinessChanged: true }), 'session')[0]).toBe(
      'why_session_changed',
    );
    expect(suggestedQuestions(input({ hasReview: true }), 'review')).toEqual([
      'why_review',
      'why_target',
      'protein_need',
      'loss_pace',
    ]);
    expect(suggestedQuestions(input(), 'targets')[0]).toBe('why_target');
  });

  it('never suggests weight-loss pace to a minor, a low BMI or a non-lose goal', () => {
    for (const flags of [['teen_limited'], ['low_bmi'], ['low_target_bmi']] as const) {
      expect(suggestedQuestions(input({ flags }), null)).not.toContain('loss_pace');
    }
    expect(suggestedQuestions(input({ goalApplied: 'gain' }), null)).not.toContain('loss_pace');
  });

  it('has no numeric topic with ed_soft_stop or pregnancy', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as const) {
      const flags = [flag];
      expect(
        suggestedQuestions(
          input({ goalApplied: 'maintain', flags, hasReview: true, readinessChanged: true }),
          'targets',
        ),
      ).toEqual(['why_session_changed', 'rest_between_sets', 'sleep_training']);
    }
  });
});

describe('coach suggestions (spec 033 AC17)', () => {
  const TODAY = '2026-12-23';
  const gym = { exercises: [{}] as never };
  const run = { exercises: [] };

  it('come after the entry point and before the rest, each only with data', () => {
    const coach = { progress: true, protein: true, muscles: true };
    expect(suggestedQuestions(input({ coach }), 'targets')).toEqual([
      'why_target',
      'coach_progress',
      'coach_protein_foods',
      'coach_muscles',
    ]);
    expect(
      suggestedQuestions(
        input({ coach: { progress: false, protein: true, muscles: false } }),
        null,
      ),
    ).toEqual(['coach_protein_foods', 'why_target', 'protein_need', 'loss_pace']);
  });

  it('never show without the coach', () => {
    expect(suggestedQuestions(input({ coach: null }), null).join()).not.toContain('coach_');
  });

  it('need two finished weeks of workouts, and of sets for the muscles', () => {
    const at = (localDate: string, w: typeof gym | typeof run) => ({ localDate, ...w });
    // The week in course does not count.
    expect(
      coachSuggestionData([at('2026-12-15', gym), at('2026-12-22', gym)], false, TODAY),
    ).toEqual({ progress: false, muscles: false, protein: false });
    expect(
      coachSuggestionData([at('2026-12-15', gym), at('2026-12-08', run)], true, TODAY),
    ).toEqual({ progress: true, muscles: false, protein: true });
    expect(
      coachSuggestionData([at('2026-12-15', gym), at('2026-12-08', gym)], true, TODAY).muscles,
    ).toBe(true);
  });
});
