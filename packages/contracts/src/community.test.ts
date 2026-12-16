import { describe, expect, it } from 'vitest';
import {
  AliasRequestSchema,
  CommunityListQuerySchema,
  CommunityRecipeCardSchema,
  PublicationRequestSchema,
  RatingRequestSchema,
  ReportRequestSchema,
} from './community';
import { CONSENT_VERSION } from './consent-version';
import { ApiErrorCodeSchema } from './errors';

describe('AliasRequestSchema (spec 026 AC1)', () => {
  it.each(['ana', 'Cocina.Ana_92', 'josé-luis', 'Ñandú'])('accepts %s', (alias) => {
    expect(AliasRequestSchema.safeParse({ alias }).success).toBe(true);
  });

  it.each(['ab', 'a'.repeat(25), 'ana maría', 'ana@mail', 'ana!'])('refuses %s', (alias) => {
    expect(AliasRequestSchema.safeParse({ alias }).success).toBe(false);
  });

  it('trims the alias', () => {
    expect(AliasRequestSchema.parse({ alias: '  ana  ' }).alias).toBe('ana');
  });
});

describe('PublicationRequestSchema (AC1)', () => {
  const base = {
    description: null,
    steps: null,
    mealTypes: ['lunch'],
    declaredDiet: null,
    prepMinutes: null,
  };

  it('accepts a publication with only its meals', () => {
    expect(PublicationRequestSchema.safeParse(base).success).toBe(true);
  });

  it('holds the texts to their limits', () => {
    expect(
      PublicationRequestSchema.safeParse({ ...base, description: 'a'.repeat(501) }).success,
    ).toBe(false);
    expect(PublicationRequestSchema.safeParse({ ...base, steps: 'a'.repeat(2001) }).success).toBe(
      false,
    );
  });

  it('refuses a repeated meal, a diet outside vegetarian and vegan, and a time out of range', () => {
    expect(
      PublicationRequestSchema.safeParse({ ...base, mealTypes: ['lunch', 'lunch'] }).success,
    ).toBe(false);
    expect(PublicationRequestSchema.safeParse({ ...base, declaredDiet: 'omnivore' }).success).toBe(
      false,
    );
    expect(PublicationRequestSchema.safeParse({ ...base, prepMinutes: 0 }).success).toBe(false);
    expect(PublicationRequestSchema.safeParse({ ...base, prepMinutes: 241 }).success).toBe(false);
  });
});

describe('CommunityListQuerySchema (AC5, AC6, AC7)', () => {
  it('defaults to the community, the best rated first, in Spanish', () => {
    expect(CommunityListQuerySchema.parse({})).toEqual({
      source: 'community',
      sort: 'top_rated',
      locale: 'es',
    });
  });

  it('reads the benefits as a comma-separated list', () => {
    const query = CommunityListQuerySchema.parse({ benefits: 'high_protein,up_to_400_kcal' });
    expect(query.benefits).toEqual(['high_protein', 'up_to_400_kcal']);
  });

  it('refuses an unknown or repeated benefit', () => {
    expect(CommunityListQuerySchema.safeParse({ benefits: 'low_kcal' }).success).toBe(false);
    expect(CommunityListQuerySchema.safeParse({ benefits: 'high_fat,high_fat' }).success).toBe(
      false,
    );
  });

  it('takes only the star minimums offered', () => {
    expect(CommunityListQuerySchema.parse({ minStars: '4.5' }).minStars).toBe(4.5);
    expect(CommunityListQuerySchema.safeParse({ minStars: '2' }).success).toBe(false);
  });

  it('reads the allergen switch and the cursor from strings', () => {
    const query = CommunityListQuerySchema.parse({ withAllergens: 'true', cursor: '20' });
    expect(query.withAllergens).toBe(true);
    expect(query.cursor).toBe(20);
  });
});

describe('CommunityRecipeCardSchema (AC15)', () => {
  it('has no field for the author besides the alias', () => {
    const card = CommunityRecipeCardSchema.parse({
      availability: 'available',
      id: '00000000-0000-4000-8000-000000000001',
      source: 'community',
      foodId: '00000000-0000-4000-8000-000000000001',
      name: 'Lentejas',
      alias: 'ana',
      own: false,
      rating: { mean: 4.5, count: 2 },
      saveCount: 3,
      saved: false,
      perServing: { kcal: 420, proteinG: 22 },
      benefits: ['high_protein'],
      prepMinutes: 40,
      mealTypes: ['lunch'],
      diets: ['vegan', 'vegetarian', 'pescatarian', 'omnivore'],
      dietByAuthor: false,
      allergens: [],
      allergensUnchecked: false,
      userAllergens: [],
      publishedAt: '2026-12-15T10:00:00.000Z',
      ownerId: '00000000-0000-4000-8000-000000000002',
    });
    expect(card).not.toHaveProperty('ownerId');
  });
});

describe('ratings and reports (AC9, AC11)', () => {
  it('takes 1 to 5 whole stars', () => {
    expect(RatingRequestSchema.safeParse({ stars: 5 }).success).toBe(true);
    expect(RatingRequestSchema.safeParse({ stars: 0 }).success).toBe(false);
    expect(RatingRequestSchema.safeParse({ stars: 4.5 }).success).toBe(false);
  });

  it('takes a reason and a note of at most 300 characters', () => {
    expect(ReportRequestSchema.safeParse({ reason: 'spam', note: null }).success).toBe(true);
    expect(ReportRequestSchema.safeParse({ reason: 'spam', note: 'a'.repeat(301) }).success).toBe(
      false,
    );
    expect(ReportRequestSchema.safeParse({ reason: 'boring', note: null }).success).toBe(false);
  });
});

describe('error codes (spec 026)', () => {
  it.each([
    'text_rejected',
    'diet_mismatch',
    'alias_taken',
    'alias_change_too_soon',
    'alias_required',
    'not_publishable',
    'own_recipe',
    'already_reported',
    'daily_limit',
  ])('knows %s', (code) => {
    expect(ApiErrorCodeSchema.safeParse(code).success).toBe(true);
  });
});

describe('consent (AC16)', () => {
  it('raises the consent version: the text says published recipes are seen with the alias', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v17');
  });
});
