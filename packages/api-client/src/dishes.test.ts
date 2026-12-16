import { CONSENT_VERSION } from '@pt/contracts';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  cachedDish,
  dishesByFood,
  dishesQueryOptions,
  dishKeys,
  dishQueryOptions,
  DISHES_STALE_MS,
} from './dishes';
import { createMockApiClient } from './mock/backend';
import { mockDishList } from './mock/dishes';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { profileInput } from './test/fixtures';

const NOW = new Date('2026-11-11T10:00:00.000Z');

async function setup() {
  const api = createMockApiClient({
    getAccessToken: async () => mockAccessToken(mockUserFromEmail('ana@example.com')),
    onUnauthorized: () => undefined,
    now: () => NOW,
  });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile(profileInput);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { api, queryClient };
}

describe('the dish catalog cache (spec 025)', () => {
  it('keeps the list of one language only: fetching a language drops the others', async () => {
    const { api, queryClient } = await setup();
    await queryClient.fetchQuery(dishesQueryOptions(api, 'en'));
    queryClient.setQueryData(dishKeys.dish(mockDishList('en').dishes[0]!.id, 'en'), null);
    expect(queryClient.getQueryData(dishKeys.list('en'))).toBeDefined();

    await queryClient.fetchQuery(dishesQueryOptions(api, 'es'));
    expect(queryClient.getQueryData(dishKeys.list('en'))).toBeUndefined();
    expect(queryClient.getQueryCache().findAll({ queryKey: dishKeys.dishAll })).toEqual([]);
    expect(queryClient.getQueryData(dishKeys.list('es'))).toEqual(mockDishList('es'));
  });

  it('fetches the list again only after half a day', async () => {
    const { api, queryClient } = await setup();
    const listDishes = vi.spyOn(api, 'listDishes');
    await queryClient.fetchQuery(dishesQueryOptions(api, 'es'));
    await queryClient.fetchQuery(dishesQueryOptions(api, 'es'));
    expect(listDishes).toHaveBeenCalledOnce();
    expect(dishesQueryOptions(api, 'es').staleTime).toBe(DISHES_STALE_MS);
  });

  it('opens a dish from the cached list, without asking the API (AC3, offline)', async () => {
    const { api, queryClient } = await setup();
    await queryClient.fetchQuery(dishesQueryOptions(api, 'es'));
    const getDish = vi.spyOn(api, 'getDish');
    const dish = mockDishList('es').dishes[3]!;
    expect(cachedDish(queryClient, dish.id, 'es')?.dish).toEqual(dish);
    const data = await queryClient.fetchQuery(dishQueryOptions(api, queryClient, dish.id, 'es'));
    expect(data).toEqual(dish);
    expect(getDish).not.toHaveBeenCalled();
  });

  it('asks the API for a dish the device has no list for', async () => {
    const { api, queryClient } = await setup();
    const dish = mockDishList('en').dishes[5]!;
    expect(cachedDish(queryClient, dish.id, 'en')).toBeNull();
    const getDish = vi.spyOn(api, 'getDish');
    const data = await queryClient.fetchQuery(dishQueryOptions(api, queryClient, dish.id, 'en'));
    expect(data).toEqual(dish);
    expect(getDish).toHaveBeenCalledWith(dish.id, 'en');
  });

  it('maps each variant food to its dish and variant (AC2)', () => {
    const { dishes } = mockDishList('es');
    const byFood = dishesByFood(dishes);
    expect(byFood.size).toBe(dishes.reduce((n, d) => n + d.variants.length, 0));
    const dish = dishes[0]!;
    const last = dish.variants.at(-1)!;
    expect(byFood.get(last.food.id)).toEqual({ dish, variant: last.variant });
  });
});
