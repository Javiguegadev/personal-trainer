import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadDishFiles } from './load';
import { formatMockDishData, mockDishData, mockDishesPath } from './mock';

describe('the mock backend dishes (spec 025)', () => {
  it('match the committed CSVs and snapshot (run `pnpm --filter @pt/db dishes:snapshot`)', () => {
    const expected = formatMockDishData(mockDishData(loadDishFiles()));
    expect(readFileSync(mockDishesPath, 'utf8').replace(/\r\n/g, '\n')).toBe(expected);
  });

  it('write one food or dish per line, as valid JSON', () => {
    const data = mockDishData(loadDishFiles());
    const text = formatMockDishData(data);
    expect(JSON.parse(text)).toEqual(data);
    expect(text.split('\n').length).toBe(data.foods.length + data.dishes.length + 7);
  });
});
