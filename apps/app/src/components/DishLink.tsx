import { dishesByFood } from '@pt/api-client';
import type { Food } from '@pt/contracts';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { useDishes } from '@/lib/api';
import { Button } from './Button';

/**
 * "Ver el plato" under the portion of a dish variant (spec 025 AC2, AC3): opens its dish on that
 * version. `mode` is what the add screen underneath does with a version chosen there (`dishChoice`):
 * log it or plan it. Nothing while the device does not have the dish catalog (offline, never fetched).
 */
export function DishLink({ food, mode }: { food: Food; mode: 'log' | 'plan' }) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const dishes = useDishes(locale, { enabled: food.origin === 'dish' });
  const byFood = useMemo(() => dishesByFood(dishes.data?.dishes ?? []), [dishes.data]);
  const found = food.origin === 'dish' ? byFood.get(food.id) : undefined;
  if (!found) return null;
  return (
    <Button
      variant="secondary"
      label={t.dishes.open}
      accessibilityLabel={format(t.dishes.openLabel, { dish: found.dish.name })}
      onPress={() =>
        router.push({
          pathname: '/food/dishes/[id]',
          params: { id: found.dish.id, variant: found.variant, mode },
        })
      }
      testID="dish-open"
    />
  );
}
