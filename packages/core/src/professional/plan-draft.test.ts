import type { Food } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  loggedItem,
  plannedActivity,
  plannedItem,
  plannedSession,
  RICE,
  SERVING,
  uuid,
} from '../plan/test-fixtures';
import { clientRecentFoods, planProposalPayload, proposalFoodResults } from './plan-draft';

/**
 * A professional's plan composer (spec 022 AC11, D31): the client's recent foods, the search that
 * never offers the professional's own foods, and the proposal built from the composer's rows.
 */

const own = (n: number, name: string, over: Partial<Food> = {}): Food => ({
  ...RICE,
  id: uuid(n),
  key: `own-${n}`,
  name,
  brand: null,
  origin: 'manual',
  ...over,
});

describe('clientRecentFoods: what the client logged lately (D31)', () => {
  it('lists each food once, newest first, with the portion of its last log', () => {
    const items = [
      loggedItem({ id: uuid(101), localDate: '2026-11-23', foodId: RICE.id, grams: 150 }),
      loggedItem({
        id: uuid(102),
        localDate: '2026-11-24',
        foodId: RICE.id,
        servingId: SERVING,
        servings: 2,
        grams: 400,
      }),
      loggedItem({
        id: uuid(103),
        localDate: '2026-11-24',
        foodId: uuid(610),
        grams: 80,
        recordedAt: '2026-11-24T08:00:00.000Z',
      }),
    ];
    expect(clientRecentFoods(items, 10)).toEqual([
      { foodId: RICE.id, portion: { kind: 'serving', servingId: SERVING, servings: 2 } },
      { foodId: uuid(610), portion: { kind: 'grams', grams: 80, unit: 'g' } },
    ]);
  });

  it('skips quick adds and keeps the limit', () => {
    const items = [
      loggedItem({ id: uuid(101), foodId: null, grams: null, label: 'Menú del día' }),
      loggedItem({ id: uuid(102), foodId: uuid(611) }),
      loggedItem({ id: uuid(103), foodId: uuid(612), localDate: '2026-11-24' }),
    ];
    expect(clientRecentFoods(items, 1).map((r) => r.foodId)).toEqual([uuid(611)]);
  });
});

describe('proposalFoodResults: the search of a proposal (D31)', () => {
  const tortilla = own(610, 'Tortilla de patatas de casa');
  const clientFoods = [tortilla, own(611, 'Batido de avena')];
  const proOwn = own(620, 'Tortilla de la nutricionista');
  const catalog = { ...RICE, id: uuid(630), key: 'd-tortilla', name: 'Tortilla de patatas' };

  it("puts the client's matching foods first and drops the professional's own", () => {
    expect(
      proposalFoodResults({
        query: 'tortilla',
        locale: 'es',
        clientFoods,
        results: [proOwn, catalog],
        limit: 20,
      }).map((f) => f.id),
    ).toEqual([tortilla.id, catalog.id]);
  });

  it('lists a food once when the search also returned it', () => {
    expect(
      proposalFoodResults({
        query: 'tortilla',
        locale: 'es',
        clientFoods,
        results: [catalog, { ...tortilla }],
        limit: 20,
      }).map((f) => f.id),
    ).toEqual([tortilla.id, catalog.id]);
  });

  it('keeps scanned products, which every user can use', () => {
    const scanned = { ...catalog, id: uuid(640), key: 'off-1', origin: 'off' as const };
    expect(
      proposalFoodResults({ query: 'zz', locale: 'es', clientFoods, results: [scanned], limit: 5 }),
    ).toEqual([scanned]);
  });
});

describe('planProposalPayload: the proposal from the composer (AC11)', () => {
  it('sends each meal row as its food and portion, and each session without its id', () => {
    const grams = plannedItem({ id: uuid(1), localDate: '2026-11-27', grams: 180 });
    const serving = plannedItem({
      id: uuid(2),
      localDate: '2026-11-28',
      mealType: 'lunch',
      servingId: SERVING,
      servings: 1.5,
      grams: 300,
    });
    const gym = plannedSession({ localDate: '2026-11-27' });
    const sport = plannedActivity({ localDate: '2026-11-28' });
    expect(planProposalPayload({ mealItems: [grams, serving], workouts: [gym, sport] })).toEqual({
      kind: 'plan',
      mealItems: [
        {
          localDate: '2026-11-27',
          mealType: 'dinner',
          foodId: RICE.id,
          portion: { kind: 'grams', grams: 180, unit: 'g' },
        },
        {
          localDate: '2026-11-28',
          mealType: 'lunch',
          foodId: RICE.id,
          portion: { kind: 'serving', servingId: SERVING, servings: 1.5 },
        },
      ],
      workouts: [
        {
          kind: 'gym',
          localDate: '2026-11-27',
          startMinute: gym.startMinute,
          name: gym.name,
          minutes: gym.minutes,
          programSessionId: gym.programSessionId,
          repeatWorkoutId: null,
        },
        {
          kind: 'sport',
          localDate: '2026-11-28',
          startMinute: sport.startMinute,
          activity: null,
          name: 'Fútbol',
          minutes: 90,
          isMatch: false,
        },
      ],
    });
  });
});
