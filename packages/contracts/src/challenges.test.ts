import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  AchievementCodeSchema,
  CHALLENGE_AREAS,
  CHALLENGE_RULES,
  ChallengeKindSchema,
  ChallengeOfferSchema,
  ChallengesResponseSchema,
  ChooseChallengeRequestSchema,
  STARTER_CHALLENGES,
} from './challenges';

describe('CHALLENGE_RULES (spec 036)', () => {
  it('has a target and an area for every kind, and always leaves two days free', () => {
    for (const kind of ChallengeKindSchema.options) {
      const { min, max } = CHALLENGE_RULES.targets[kind];
      expect(min).toBeGreaterThanOrEqual(2);
      expect(max).toBeLessThanOrEqual(5);
      expect(CHALLENGE_AREAS[kind]).toBeDefined();
    }
  });

  it('asks a new account for no training', () => {
    expect(STARTER_CHALLENGES.map((kind) => CHALLENGE_AREAS[kind])).not.toContain('training');
  });
});

describe('ACHIEVEMENTS', () => {
  it('describes every code, with points', () => {
    expect(Object.keys(ACHIEVEMENTS)).toEqual(AchievementCodeSchema.options);
    for (const { points } of Object.values(ACHIEVEMENTS)) expect(points).toBeGreaterThan(0);
  });
});

describe('the schemas', () => {
  it('refuse a target of 6 days', () => {
    const offer = { kind: 'water_days', usual: 5, target: 5 };
    expect(ChallengeOfferSchema.safeParse(offer).success).toBe(true);
    expect(ChallengeOfferSchema.safeParse({ ...offer, target: 6 }).success).toBe(false);
  });

  it('take a dropped choice', () => {
    expect(ChooseChallengeRequestSchema.parse({ kind: null, today: '2026-12-24' }).kind).toBeNull();
    expect(
      ChooseChallengeRequestSchema.safeParse({ kind: 'lose_weight', today: '2026-12-24' }).success,
    ).toBe(false);
  });

  it('take a hidden answer', () => {
    const hidden = {
      status: 'hidden',
      week: null,
      achievements: [],
      points: 0,
      unseen: { challenges: [], achievements: [], recognised: [] },
    };
    expect(ChallengesResponseSchema.parse(hidden)).toEqual(hidden);
  });
});
